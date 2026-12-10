package com.boqlet.api.identity.sso;

import com.boqlet.api.http.ApiException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Encrypts an SSO connection's client secret at rest (review D-51): AES-256-GCM with a key derived from the server's
 * signing secret (`BOQLET_INVITATION_SECRET`, HMAC-SHA256 of a fixed label), the org's id as associated data, so a
 * sealed secret copied to another org's row doesn't open. A database dump alone doesn't hold a usable secret. Rotating
 * the signing secret means owners enter their client secrets again (`sso_secret_unreadable` until they do).
 */
@Component
public class SecretBox {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String VERSION = "v1.";
    private final byte[] signingSecret;

    SecretBox(@Value("${boqlet.auth.invitation-secret:}") String secret) {
        this.signingSecret = secret.getBytes(StandardCharsets.UTF_8);
    }

    public String seal(UUID org, String plain) {
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            cipher.updateAAD(org.toString().getBytes(StandardCharsets.US_ASCII));
            byte[] sealed = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return VERSION + Base64.getUrlEncoder().withoutPadding().encodeToString(
                    ByteBuffer.allocate(iv.length + sealed.length).put(iv).put(sealed).array());
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("Cannot encrypt the client secret.", failure);
        }
    }

    public String open(UUID org, String sealed) {
        if (sealed == null || !sealed.startsWith(VERSION)) throw unreadable();
        try {
            byte[] bytes = Base64.getUrlDecoder().decode(sealed.substring(VERSION.length()));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, bytes, 0, 12));
            cipher.updateAAD(org.toString().getBytes(StandardCharsets.US_ASCII));
            return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException failure) {
            throw unreadable();
        }
    }

    /** Whether secrets can be sealed at all (a signing secret of at least 32 bytes is configured). */
    public boolean available() {
        return signingSecret.length >= 32;
    }

    private SecretKeySpec key() throws GeneralSecurityException {
        if (!available()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "sso_unavailable",
                    "Enterprise sign-in is not configured on this server.", Map.of());
        }
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(signingSecret, "HmacSHA256"));
        return new SecretKeySpec(mac.doFinal("boqlet sso client secret v1".getBytes(StandardCharsets.US_ASCII)), "AES");
    }

    private static ApiException unreadable() {
        return new ApiException(HttpStatus.CONFLICT, "sso_secret_unreadable",
                "The stored client secret can't be read; an owner enters it again.", Map.of());
    }
}
