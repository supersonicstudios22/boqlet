package com.boqlet.pricing;

import com.boqlet.api.http.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * A vendor invitation's token (F17 §1): derived from the link and its nonce with the server's signing secret
 * (`BOQLET_INVITATION_SECRET`, as the core's invitations), so neither the database nor the email outbox holds a usable
 * token; `pricing.vendor_links` keeps only its SHA-256. 43 URL-safe characters, the shape the core's set-password
 * accepts (a vendor without an account creates it from the invitation, `CoreModule.accountInvitation`).
 */
@Component
class VendorTokens {
    private final byte[] secret;

    VendorTokens(@Value("${boqlet.auth.invitation-secret:}") String secret) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    String token(UUID link, UUID nonce) {
        if (secret.length < 32) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "invitation_unavailable", "Invitation delivery is not configured.", Map.of());
        }
        try {
            var mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(secret, "HmacSHA256"));
            byte[] bytes = mac.doFinal(("vendor-invitation:" + link + ":" + nonce).getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException(failure);
        }
    }

    static boolean wellFormed(String token) {
        return token != null && token.matches("[A-Za-z0-9_-]{43}");
    }

    /** SHA-256, hex: how the core hashes its link tokens too. */
    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException(failure);
        }
    }
}
