package com.boqlet.api.identity;

import com.boqlet.contract.api.SessionsApi;
import com.boqlet.contract.model.OpenSessionRequest;
import com.boqlet.contract.model.Session;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SessionController implements SessionsApi {
    static final String COOKIE = "boqlet_session";

    private final Sessions sessions;
    private final boolean secureCookie;

    SessionController(Sessions sessions, @Value("${boqlet.auth.secure-cookie:true}") boolean secureCookie) {
        this.sessions = sessions;
        this.secureCookie = secureCookie;
    }

    /**
     * The session the browser is signed in to: native sign-in (`POST /auth/sign-in`, P50) opens it and answers
     * the takeover question; this only binds the app to it. Sign-in is the only way in (D209).
     */
    @Override
    public ResponseEntity<Session> openSession(OpenSessionRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(Login.current().session());
    }

    @Override
    public ResponseEntity<Session> getCurrentSession() {
        return ResponseEntity.ok(Login.current().session());
    }

    @Override
    public ResponseEntity<Void> closeCurrentSession() {
        sessions.close(Login.current());
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookie("").maxAge(0).build().toString()).build();
    }

    private ResponseCookie.ResponseCookieBuilder cookie(String value) {
        return cookie(value, secureCookie);
    }

    static ResponseCookie.ResponseCookieBuilder cookie(String value, boolean secure) {
        return ResponseCookie.from(COOKIE, value).httpOnly(true).secure(secure).sameSite("Lax").path("/api/v1");
    }

    /** The header that removes the session cookie (sign-out, account deletion). */
    static String clearedCookie(boolean secure) {
        return cookie("", secure).maxAge(0).build().toString();
    }
}
