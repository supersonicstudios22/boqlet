package com.boqlet.api.identity;

import com.boqlet.contract.model.Session;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

final class SessionConflict extends RuntimeException {
    /** The request attribute a sign-in route sets when its body asked for the question as an answer (`askTakeover`). */
    static final String ASK = SessionConflict.class.getName() + ".ask";

    final Session active;

    SessionConflict(Session active) {
        super("Another session is active.");
        this.active = active;
    }

    /**
     * The takeover question (P22). `409 session_active`, or, for a sign-in that asked for it (QA BUG-117: the app,
     * whose browser logs a 409 as a failed request though the question is an expected answer), `200` with the active
     * session alone. Either way the sign-in's transaction has rolled back: nothing is opened, no cookie is set, and
     * whatever the attempt used (a two-step code, the SSO state) is still good for the takeover.
     */
    ResponseEntity<Map<String, Object>> answer(HttpServletRequest request) {
        if (Boolean.TRUE.equals(request.getAttribute(ASK))) {
            return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(Map.of("activeSession", active));
        }
        return ResponseEntity.status(HttpStatus.CONFLICT).header(HttpHeaders.CACHE_CONTROL, "no-store").body(
                Map.of("code", "session_active", "message", getMessage(), "activeSession", active));
    }
}
