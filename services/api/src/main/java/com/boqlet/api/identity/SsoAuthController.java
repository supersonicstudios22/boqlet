package com.boqlet.api.identity;

import com.boqlet.api.http.ApiException;
import com.boqlet.api.identity.sso.SsoSignIn;
import com.boqlet.contract.model.Session;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.WebUtils;

/**
 * Review D-51: SSO sign-in on the sign-in page's email-first step. Served with native sign-in only (its session cookie
 * is the one this opens); the Origin check of {@code NativeIdentityFilter} applies to both calls.
 */
@RestController
@RequestMapping("/api/v1/auth/sso")
@ConditionalOnProperty(name = "BOQLET_NATIVE_AUTH", havingValue = "true")
class SsoAuthController {
    /** Binds a sign-in to the browser that started it (login CSRF): random, HttpOnly, only sent to these two routes. */
    static final String BROWSER_COOKIE = "boqlet_sso";
    /** Every start counts, per source address, in the 15-minute windows of `native_auth_limits`. */
    static final int STARTS_PER_SOURCE = 60;
    private static final java.util.regex.Pattern EMAIL = java.util.regex.Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");

    private final SsoSignIn sso;
    private final NativeCredentials credentials;
    private final boolean secure;

    SsoAuthController(SsoSignIn sso, NativeCredentials credentials, @Value("${boqlet.auth.secure-cookie:true}") boolean secure) {
        this.sso = sso;
        this.credentials = credentials;
        this.secure = secure;
    }

    @PostMapping("/start")
    ResponseEntity<Map<String, Object>> start(@RequestBody Start body, HttpServletRequest request) {
        String source = "sso-source:" + NativeCredentials.hash(request.getRemoteAddr());
        credentials.requireUnder(source, STARTS_PER_SOURCE);
        credentials.count(source);
        String email = body.email() == null ? "" : IdentityService.normalizeEmail(body.email());
        if (email.length() > 254 || !EMAIL.matcher(email).matches()
                || (body.returnTo() != null && body.returnTo().length() > 2000)) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Enter a valid email.");
        }
        String browser = NativeCredentials.token();
        var url = sso.start(email, returnTo(body.returnTo()), browser);
        if (url.isEmpty()) {
            return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(Map.of("sso", false));
        }
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header(HttpHeaders.SET_COOKIE, browserCookie(browser, 600))
                .body(Map.of("sso", true, "authorizationUrl", url.get()));
    }

    @PostMapping("/callback")
    ResponseEntity<Map<String, Object>> callback(@RequestBody Callback body, HttpServletRequest request) {
        String source = "source:" + NativeCredentials.hash(request.getRemoteAddr());
        credentials.requireUnder(source, NativeCredentials.FAILURES_PER_SOURCE);
        if (body.state() == null || body.state().length() > 200 || (body.code() != null && body.code().length() > 4000)
                || (body.deviceLabel() != null && body.deviceLabel().length() > 120)
                || (body.mfaCode() != null && body.mfaCode().length() > 64)) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "The sign-in answer is malformed.");
        }
        request.setAttribute(SessionConflict.ASK, Boolean.TRUE.equals(body.askTakeover()));
        var cookie = WebUtils.getCookie(request, BROWSER_COOKIE);
        SsoSignIn.Completed completed;
        try {
            completed = sso.complete(body.state(), body.code(), cookie == null ? null : cookie.getValue());
        } catch (ApiException refused) {
            if ("sso_failed".equals(refused.body().code())) credentials.count(source);
            throw refused;
        }
        String device = body.deviceLabel() == null || body.deviceLabel().isBlank() ? "Web browser" : body.deviceLabel().strip();
        String secret = NativeCredentials.token();
        Session session;
        try {
            // Gap G-007: an account with two-step sign-in gives its code (the same state, within its ten minutes).
            session = credentials.signInVerified(completed.user(), body.mfaCode(), secret, device,
                    UserAgents.client(request.getHeader(HttpHeaders.USER_AGENT)), Boolean.TRUE.equals(body.takeover()));
        } catch (ApiException refused) {
            if ("mfa_invalid".equals(refused.body().code())) credentials.count(source);
            // QA BUG-132: asked for as an answer (`askCode`), "give the two-step code" is a 200; the state is still good.
            if (Boolean.TRUE.equals(body.askCode()) && CodeQuestion.is(refused)) return CodeQuestion.answer();
            throw refused;
        }
        sso.finish(body.state());
        var answer = new LinkedHashMap<String, Object>();
        answer.put("session", session);
        answer.put("returnTo", completed.returnTo());
        return ResponseEntity.status(HttpStatus.CREATED).header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header(HttpHeaders.SET_COOKIE, ResponseCookie.from(SessionController.COOKIE, secret).secure(secure)
                        .httpOnly(true).sameSite("Lax").path("/api/v1").build().toString())
                .header(HttpHeaders.SET_COOKIE, browserCookie("", 0))
                .body(answer);
    }

    /** A path on the app, else its home: never another site (`//host`, `/\host`, a scheme). */
    static String returnTo(String raw) {
        if (raw == null || !raw.startsWith("/") || raw.startsWith("//") || raw.contains("\\") || raw.chars().anyMatch(c -> c < 0x20)) {
            return "/";
        }
        return raw;
    }

    private String browserCookie(String value, long maxAge) {
        return ResponseCookie.from(BROWSER_COOKIE, value).secure(secure).httpOnly(true).sameSite("Lax")
                .path("/api/v1/auth/sso").maxAge(maxAge).build().toString();
    }

    @ExceptionHandler(SessionConflict.class)
    ResponseEntity<Map<String, Object>> conflict(SessionConflict failure, HttpServletRequest request) {
        return failure.answer(request);
    }

    record Start(String email, String returnTo) {}
    record Callback(String state, String code, String deviceLabel, Boolean takeover, String mfaCode, Boolean askTakeover,
                    Boolean askCode) {}
}
