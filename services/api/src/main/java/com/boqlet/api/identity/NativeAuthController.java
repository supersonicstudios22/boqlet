package com.boqlet.api.identity;

import com.boqlet.api.billing.PlatformConfig;
import com.boqlet.contract.model.Session;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
@ConditionalOnProperty(name = "BOQLET_NATIVE_AUTH", havingValue = "true")
class NativeAuthController {
    private static final java.util.regex.Pattern EMAIL = java.util.regex.Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
    /** Sign-ups a source address may ask for in 15 minutes while the human check's provider can't be reached. */
    static final int UNCHECKED_SIGN_UPS_PER_SOURCE = 3;
    private final NativeCredentials credentials;
    private final PlatformConfig platform;
    private final FormTokens forms;
    private final HumanVerification humans;
    private final com.boqlet.api.identity.sso.SsoConnections sso;
    private final boolean secure;

    NativeAuthController(NativeCredentials credentials, PlatformConfig platform, FormTokens forms, HumanVerification humans,
                         com.boqlet.api.identity.sso.SsoConnections sso, @Value("${boqlet.auth.secure-cookie:true}") boolean secure) {
        this.sso = sso;
        this.credentials = credentials;
        this.platform = platform;
        this.forms = forms;
        this.humans = humans;
        this.secure = secure;
    }

    /** Whether sign-up is open and, while it is, the form's signed token (review D-12). */
    @GetMapping("/sign-up")
    ResponseEntity<Map<String, Object>> signUpStatus() {
        boolean open = platform.publicSignUp();
        String token = open ? forms.issue() : null;
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(token == null ? Map.of("open", open) : Map.of("open", open, "formToken", token));
    }

    /**
     * Public sign-up (P57). 202 whether or not anything is sent, so the answer doesn't tell which
     * addresses have accounts; a filled honeypot (website), a form sent within 3 seconds of its token
     * being issued (measured by the server, review D-12) or a failed human check sends nothing. While the human
     * check's provider can't be reached, a source address gets 3 sign-ups in 15 minutes instead of 20
     * (`HumanVerification`). The page's `utm_*` and `ref` (`attribution`) go with the link to the new account.
     */
    @PostMapping("/sign-up")
    ResponseEntity<Void> signUp(@RequestBody SignUp body, HttpServletRequest request) {
        if (!platform.publicSignUp()) {
            throw IdentityService.failure(HttpStatus.FORBIDDEN, "sign_up_closed", "Accounts are made by invitation for now.");
        }
        String email = linkRequest("sign-up", body.email(), request);
        if ((body.locale() != null && body.locale().length() > 64) || (body.website() != null && body.website().length() > 200)
                || (body.challengeResponse() != null && body.challengeResponse().length() > 4000)) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Enter your email.");
        }
        String attribution = body.attribution() == null ? null : Attributions.json(body.attribution().utmSource(),
                body.attribution().utmMedium(), body.attribution().utmCampaign(), body.attribution().utmContent(), body.attribution().ref());
        // The browser's own `elapsedMs` is not trusted any more: the token says when the form was issued.
        boolean tooFast = forms.check(body.formToken()) == FormTokens.Verdict.TOO_FAST;
        boolean bot = (body.website() != null && !body.website().isEmpty()) || tooFast;
        if (!bot) {
            var human = humans.verify("sign_up", body.challengeResponse(), request.getRemoteAddr());
            if (human == HumanVerification.Outcome.UNCHECKED) {
                String unchecked = "sign-up-unchecked:" + NativeCredentials.hash(request.getRemoteAddr());
                credentials.requireUnder(unchecked, UNCHECKED_SIGN_UPS_PER_SOURCE);
                credentials.count(unchecked);
            }
            bot = human == HumanVerification.Outcome.FAILED;
        }
        if (!bot) credentials.requestSignUp(email, body.locale(), attribution);
        return ResponseEntity.accepted().header(HttpHeaders.CACHE_CONTROL, "no-store").build();
    }

    /** Self-service password reset (P57): 202 whether or not the address has an account. */
    @PostMapping("/password-reset")
    ResponseEntity<Void> passwordReset(@RequestBody Reset body, HttpServletRequest request) {
        credentials.requestReset(linkRequest("reset", body.email(), request));
        return ResponseEntity.accepted().header(HttpHeaders.CACHE_CONTROL, "no-store").build();
    }

    /** The checked, normalised address of a sign-up or reset request, counted per source and per email. */
    private String linkRequest(String kind, String raw, HttpServletRequest request) {
        String source = kind + "-source:" + NativeCredentials.hash(request.getRemoteAddr());
        credentials.requireUnder(source, NativeCredentials.LINK_REQUESTS_PER_SOURCE);
        String email = raw == null ? "" : IdentityService.normalizeEmail(raw);
        if (email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Enter a valid email.");
        }
        String account = kind + "-email:" + NativeCredentials.hash(email);
        credentials.requireUnder(account, NativeCredentials.LINK_REQUESTS_PER_EMAIL);
        credentials.count(source);
        credentials.count(account);
        return email;
    }

    /**
     * QA BUG-117: whether this browser is signed in, as a `200` either way. The app asks it when it starts; the
     * `401` of `GET /sessions/current` for "nobody is signed in" is an expected answer the browser still logs as a
     * failed request. The cookie is read exactly as the session filter reads it (the session is found, checked and
     * marked seen by the same call), so a session this says is there is the one every other route accepts, and one
     * that ended, expired or was replaced is "not signed in" here and a `401` everywhere else, as before.
     */
    @GetMapping("/session")
    ResponseEntity<Map<String, Object>> sessionState(HttpServletRequest request) {
        var cookie = org.springframework.web.util.WebUtils.getCookie(request, SessionController.COOKIE);
        Session session = null;
        try {
            if (cookie != null) session = credentials.session(cookie.getValue()).session();
        } catch (com.boqlet.api.http.ApiException refused) {
            if (refused.status() != HttpStatus.UNAUTHORIZED) throw refused;
        }
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(session == null ? Map.of("signedIn", false) : Map.of("signedIn", true, "session", session));
    }

    @PostMapping("/sign-in")
    ResponseEntity<?> signIn(@RequestBody SignIn body, HttpServletRequest request) {
        request.setAttribute(SessionConflict.ASK, body.askTakeover());
        String address = NativeCredentials.hash(request.getRemoteAddr());
        credentials.requireUnder("source:" + address, NativeCredentials.FAILURES_PER_SOURCE);
        credentials.requireUnder("source-ok:" + address, NativeCredentials.SUCCESSES_PER_SOURCE);
        String email = body.email() == null ? "" : IdentityService.normalizeEmail(body.email());
        if (email.length() > 254 || email.isBlank()) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Enter an email and password.");
        }
        // Gap G-014: the required device label is checked before the sign-in's transaction, so a body without one
        // is a 400 like any other bad body (it was a 500 once the session refused it inside the transaction).
        if (body.deviceLabel() == null || body.deviceLabel().isBlank() || body.deviceLabel().length() > 120) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "A valid session device is required.");
        }
        String account = "email:" + NativeCredentials.hash(email);
        credentials.requireUnder(account, NativeCredentials.FAILURES_PER_EMAIL);
        // Review D-51: an org that requires SSO for its verified domains: the address signs in at its identity provider.
        if (sso.enforcedFor(email)) {
            throw IdentityService.failure(HttpStatus.FORBIDDEN, "sso_required", "Your organisation signs you in with SSO.");
        }
        String secret = NativeCredentials.token();
        Session session;
        try {
            session = credentials.signIn(email, body.password(), body.code(), secret, body.deviceLabel(),
                    UserAgents.client(request.getHeader(HttpHeaders.USER_AGENT)), body.takeover());
        } catch (com.boqlet.api.http.ApiException refused) {
            if ("unauthenticated".equals(refused.body().code()) || "mfa_invalid".equals(refused.body().code())) {
                credentials.count("source:" + address);
                credentials.count(account);
                credentials.signInFailed(email);
            }
            // QA BUG-132: asked for as an answer (`askCode`), "give the two-step code" is a 200, not a 401 the browser logs.
            if (body.askCode() && CodeQuestion.is(refused)) return CodeQuestion.answer();
            throw refused;
        }
        credentials.count("source-ok:" + address);
        return ResponseEntity.status(HttpStatus.CREATED).header(HttpHeaders.SET_COOKIE, sessionCookie(secret))
                .header(HttpHeaders.CACHE_CONTROL, "no-store").body(session);
    }

    /**
     * Sets the password from a link; with `signIn` (review C-28) the account is signed in in the same step,
     * `201` with the session cookie, so the person goes on to onboarding or the invitation without a
     * second sign-in.
     */
    @PostMapping("/set-password")
    ResponseEntity<Session> setPassword(@RequestBody Setup body, HttpServletRequest request) {
        String address = NativeCredentials.hash(request.getRemoteAddr());
        credentials.requireUnder("source:" + address, NativeCredentials.FAILURES_PER_SOURCE);
        credentials.requireUnder("source-ok:" + address, NativeCredentials.SUCCESSES_PER_SOURCE);
        if (body.deviceLabel() != null && body.deviceLabel().length() > 120) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_body", "The device label is at most 120 characters.");
        }
        boolean signIn = Boolean.TRUE.equals(body.signIn());
        String secret = signIn ? NativeCredentials.token() : null;
        Session session = null;
        try {
            if (signIn) {
                String device = body.deviceLabel() == null || body.deviceLabel().isBlank() ? "Web browser" : body.deviceLabel().strip();
                session = credentials.setPasswordAndSignIn(body.token(), body.password(), body.name(), terms(body), secret, device,
                        UserAgents.client(request.getHeader(HttpHeaders.USER_AGENT)));
            } else {
                credentials.setPassword(body.token(), body.password(), body.name(), terms(body));
            }
        } catch (com.boqlet.api.http.ApiException refused) {
            // A refused link and a refused password count alike, as when they shared a code (QA BUG-012).
            if (java.util.Set.of("invalid_setup", "invalid_password").contains(refused.body().code())) credentials.count("source:" + address);
            throw refused;
        }
        credentials.count("source-ok:" + address);
        // Review D-47: an account with two-step sign-in is not signed in by a link: 204, then sign in with the code.
        if (!signIn || session == null) return ResponseEntity.noContent().header(HttpHeaders.CACHE_CONTROL, "no-store").build();
        return ResponseEntity.status(HttpStatus.CREATED).header(HttpHeaders.SET_COOKIE, sessionCookie(secret))
                .header(HttpHeaders.CACHE_CONTROL, "no-store").body(session);
    }

    /** Which address a link is for (review C-28); a stale or unknown token (`stale`, QA BUG-012) counts as a failed attempt. */
    @PostMapping("/setup-link")
    ResponseEntity<com.boqlet.contract.model.SetupLink> setupLink(@RequestBody Link body, HttpServletRequest request) {
        String address = NativeCredentials.hash(request.getRemoteAddr());
        credentials.requireUnder("source:" + address, NativeCredentials.FAILURES_PER_SOURCE);
        var link = credentials.setupLink(body.token());
        if (link.getStale()) credentials.count("source:" + address);
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(link);
    }

    private static NativeCredentials.Terms terms(Setup body) {
        return new NativeCredentials.Terms(Boolean.TRUE.equals(body.acceptTerms()), body.termsVersion());
    }

    private String sessionCookie(String secret) {
        return ResponseCookie.from(SessionController.COOKIE, secret).secure(secure).httpOnly(true)
                .sameSite("Lax").path("/api/v1").build().toString();
    }

    @ExceptionHandler(SessionConflict.class)
    ResponseEntity<Map<String, Object>> conflict(SessionConflict failure, HttpServletRequest request) {
        return failure.answer(request);
    }

    record SignIn(String email, String password, String deviceLabel, boolean takeover, String code, boolean askTakeover,
                  boolean askCode) {}
    record SignUp(String email, String locale, String website, Long elapsedMs, String formToken, String challengeResponse,
                  SignUpAttribution attribution) {}
    record SignUpAttribution(String utmSource, String utmMedium, String utmCampaign, String utmContent, String ref) {}
    record Reset(String email) {}
    record Setup(String token, String password, String name, Boolean signIn, String deviceLabel, Boolean acceptTerms,
                 Integer termsVersion) {}
    record Link(String token) {}
}
