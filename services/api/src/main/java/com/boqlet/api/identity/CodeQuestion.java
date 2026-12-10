package com.boqlet.api.identity;

import com.boqlet.api.http.ApiException;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;

/**
 * QA BUG-132: "give the code of your two-step sign-in" as an answer. A right password (or a finished SSO exchange)
 * for an account with two-step sign-in and no code is `401 mfa_required`; a sign-in that asked for the question
 * (`askCode`: the app, whose browser logs a 401 as a failed request though the question is the expected next step)
 * gets `200 {codeRequired: true}` instead. It says what the 401 said and nothing more, to the same caller; no session
 * is opened and no cookie set either way, and a wrong code stays `401 mfa_invalid`.
 */
final class CodeQuestion {
    private CodeQuestion() {}

    static boolean is(ApiException refused) {
        return "mfa_required".equals(refused.body().code());
    }

    static ResponseEntity<Map<String, Object>> answer() {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(Map.of("codeRequired", true));
    }
}
