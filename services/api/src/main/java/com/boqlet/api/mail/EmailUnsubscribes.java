package com.boqlet.api.mail;

import com.boqlet.api.http.ApiException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * One-click unsubscribe from an email category (RFC 8058; the onboarding emails' `List-Unsubscribe`): the link carries a
 * token signed with the server's link secret (`BOQLET_INVITATION_SECRET`, as `LinkTokens`) that names the person and the
 * category, so it works without signing in, needs nothing stored, and can't be made for anyone else or another category.
 * It never expires: an old email's link still stops the emails. Using it sets the category off in the person's email
 * preferences (`users.notification_preferences`), as the account page's checkbox does.
 */
@Service
public class EmailUnsubscribes {
    private static final Base64.Encoder ENCODE = Base64.getUrlEncoder().withoutPadding();
    private final byte[] secret;
    private final JdbcTemplate database;

    EmailUnsubscribes(@Value("${boqlet.auth.invitation-secret:}") String secret, JdbcTemplate database) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.database = database;
    }

    /** Whether tokens can be made: the link secret is set (32 bytes or more). */
    public boolean available() { return secret.length >= 32; }

    /** `{user, 22 characters}.{category}.{signature, 43 characters}`, URL-safe. */
    public String token(UUID user, String category) {
        if (!available()) throw new IllegalStateException("Emailed links are not configured on this server.");
        if (!category.matches("[a-z][a-z0-9_]{0,40}")) throw new IllegalArgumentException("Not an email category: " + category);
        String id = ENCODE.encodeToString(ByteBuffer.allocate(16).putLong(user.getMostSignificantBits())
                .putLong(user.getLeastSignificantBits()).array());
        return id + "." + category + "." + sign(id + "." + category);
    }

    /** The person and category a token names, or null when it isn't one of ours. */
    public Subscription read(String token) {
        if (!available() || token == null || token.length() > 200) return null;
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3 || !parts[1].matches("[a-z][a-z0-9_]{0,40}")) return null;
        byte[] expected = sign(parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII);
        if (!MessageDigest.isEqual(expected, parts[2].getBytes(StandardCharsets.US_ASCII))) return null;
        try {
            byte[] id = Base64.getUrlDecoder().decode(parts[0]);
            if (id.length != 16) return null;
            var buffer = ByteBuffer.wrap(id);
            return new Subscription(new UUID(buffer.getLong(), buffer.getLong()), parts[1]);
        } catch (IllegalArgumentException malformed) {
            return null;
        }
    }

    /**
     * Turns the token's category off for its person; again is the same. A token that isn't ours, or whose person is
     * gone, is `404 not_found`. Answers the category.
     */
    public String unsubscribe(String token) {
        var subscription = read(token);
        if (subscription == null || database.update("""
                UPDATE users SET notification_preferences = notification_preferences || jsonb_build_object(?::text, false),
                    updated_at = now()
                WHERE id = ? AND deleted_at IS NULL
                """, subscription.category(), subscription.user()) == 0) {
            throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "This unsubscribe link is not valid.", Map.of());
        }
        return subscription.category();
    }

    private String sign(String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return ENCODE.encodeToString(mac.doFinal(("email-unsubscribe:" + value).getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException(failure);
        }
    }

    public record Subscription(UUID user, String category) {}
}
