package com.boqlet.api.identity;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * The sign-up form's token (review D-12): issued with the form by `GET /auth/sign-up`, signed with
 * the server's signing secret and carrying its issue time, so how long the form was open is measured
 * by the server, not reported by the browser. `{issuedAtMillis}.{nonce}.{signature}`. The public contact form has
 * its own (`GET /contact`, purpose `contact`): a token is signed for one form and is refused by the other.
 */
@Component
public class FormTokens {
    /** A form sent sooner than this after it was issued is taken for a bot's (P57). */
    public static final long MIN_FILL_MILLIS = 3000;
    /** A form older than this is refused (`form_expired`): reload the page for a new one. */
    public static final long MAX_AGE_MILLIS = 60 * 60 * 1000;

    public enum Verdict { PERSON, TOO_FAST }

    /** The sign-up form's purpose (its tokens are signed as they always were). */
    public static final String SIGN_UP = "sign-up";
    public static final String CONTACT = "contact";

    private final byte[] secret;
    private final Clock clock;

    @Autowired
    FormTokens(@Value("${boqlet.auth.invitation-secret:}") String secret) {
        this(secret, Clock.systemUTC());
    }

    FormTokens(String secret, Clock clock) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.clock = clock;
    }

    /** A new token, or null when the server has no signing secret (sign-up can't email links then either). */
    public String issue() {
        return issue(SIGN_UP);
    }

    /** A new token for the form `purpose`, or null without a signing secret. */
    public String issue(String purpose) {
        if (secret.length < 32) return null;
        String body = clock.millis() + "." + UUID.randomUUID();
        return body + "." + sign(purpose, body);
    }

    /** Whether this server can issue tokens (it has a signing secret). */
    public boolean available() {
        return secret.length >= 32;
    }

    /**
     * `PERSON` or `TOO_FAST` for a token this server issued; `400 invalid_form` for a missing, altered or
     * foreign one, `400 form_expired` past an hour, `503 link_unavailable` without a signing secret.
     */
    public Verdict check(String token) {
        return check(SIGN_UP, token);
    }

    /** As {@link #check(String)}, for a token issued for the form `purpose`. */
    public Verdict check(String purpose, String token) {
        if (secret.length < 32) throw IdentityService.failure(HttpStatus.SERVICE_UNAVAILABLE, "link_unavailable",
                "Emailed links are not configured on this server.");
        String[] parts = token == null || token.length() > 200 ? new String[0] : token.split("\\.", -1);
        if (parts.length != 3 || !parts[0].matches("\\d{1,15}")) throw invalid();
        String body = parts[0] + "." + parts[1];
        if (!MessageDigest.isEqual(sign(purpose, body).getBytes(StandardCharsets.US_ASCII), parts[2].getBytes(StandardCharsets.US_ASCII))) {
            throw invalid();
        }
        long age = clock.millis() - Long.parseLong(parts[0]);
        if (age < 0 || age > MAX_AGE_MILLIS) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "form_expired", "The form was open too long. Reload the page and try again.");
        }
        return age < MIN_FILL_MILLIS ? Verdict.TOO_FAST : Verdict.PERSON;
    }

    private String sign(String purpose, String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mac.doFinal((purpose + "-form:" + body).getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException(failure);
        }
    }

    private static RuntimeException invalid() {
        return IdentityService.failure(HttpStatus.BAD_REQUEST, "invalid_form", "Reload the page and try again.");
    }
}
