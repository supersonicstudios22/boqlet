package com.boqlet.api.identity.sso;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

/**
 * A test identity provider in the test's own JVM (review D-51): the JDK's HttpServer serving an OpenID Connect discovery
 * document, a JWKS with an RSA key made in the test, and a token endpoint that checks the client's credentials, the
 * one-time code, the redirect URI and the PKCE verifier before it hands out an ID token. {@link #authorize} plays the
 * person signing in at the provider: it reads the authorization URL the backend built and returns the code and state
 * the provider would redirect back with.
 */
public final class StubIdentityProvider implements AutoCloseable {
    public final String clientId;
    public final String clientSecret;
    private final HttpServer server;
    private final String issuer;
    private final List<RSAKey> keys = new ArrayList<>();
    private final Map<String, Grant> codes = new ConcurrentHashMap<>();
    /** How often the key set was fetched. */
    public final AtomicInteger jwksFetches = new AtomicInteger();
    /** How often the token endpoint was called. */
    public final AtomicInteger tokenCalls = new AtomicInteger();

    /** What the person signs in as, and anything the test wants to change about the ID token. */
    private record Grant(String clientId, String redirectUri, String nonce, String challenge, String subject, String email,
                         Consumer<JWTClaimsSet.Builder> tweak) {}

    public StubIdentityProvider(String clientId, String clientSecret) throws Exception {
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        keys.add(new RSAKeyGenerator(2048).keyID("key-1").generate());
        server = HttpServer.create(new InetSocketAddress(InetAddress.getByAddress(new byte[] {127, 0, 0, 1}), 0), 0);
        issuer = "http://127.0.0.1:" + server.getAddress().getPort() + "/realms/test";
        server.createContext("/realms/test/.well-known/openid-configuration", exchange -> send(exchange, 200, """
                {"issuer":"%1$s","authorization_endpoint":"%1$s/auth","token_endpoint":"%1$s/token","jwks_uri":"%1$s/certs",
                 "response_types_supported":["code"],"subject_types_supported":["public"],
                 "id_token_signing_alg_values_supported":["RS256"],"token_endpoint_auth_methods_supported":["client_secret_basic"]}
                """.formatted(issuer)));
        server.createContext("/realms/test/certs", exchange -> {
            jwksFetches.incrementAndGet();
            send(exchange, 200, new JWKSet(keys.stream().map(key -> (com.nimbusds.jose.jwk.JWK) key.toPublicJWK()).toList()).toString());
        });
        server.createContext("/realms/test/token", this::token);
        server.start();
    }

    public String issuer() {
        return issuer;
    }

    /** A new signing key; the old one leaves the key set. */
    public void rotateKey() throws Exception {
        keys.clear();
        keys.add(new RSAKeyGenerator(2048).keyID("key-" + UUID.randomUUID()).generate());
    }

    /** The person signs in at the provider: the code and state it redirects back with. */
    public Map<String, String> authorize(String authorizationUrl, String subject, String email) {
        return authorize(authorizationUrl, subject, email, builder -> {});
    }

    public Map<String, String> authorize(String authorizationUrl, String subject, String email, Consumer<JWTClaimsSet.Builder> tweak) {
        var query = query(URI.create(authorizationUrl).getRawQuery());
        if (!"code".equals(query.get("response_type")) || !"S256".equals(query.get("code_challenge_method"))
                || !query.getOrDefault("scope", "").contains("openid")) {
            throw new IllegalStateException("Not an authorization code request with PKCE: " + query.keySet());
        }
        String code = UUID.randomUUID().toString();
        codes.put(code, new Grant(query.get("client_id"), query.get("redirect_uri"), query.get("nonce"), query.get("code_challenge"),
                subject, email, tweak));
        return Map.of("code", code, "state", query.get("state"), "nonce", query.get("nonce"), "redirectUri", query.get("redirect_uri"));
    }

    /** An ID token signed with the current key (for checks without the code flow). */
    public String idToken(String audience, String nonce, Consumer<JWTClaimsSet.Builder> tweak) throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer(issuer).audience(audience).subject("subject-1").claim("nonce", nonce)
                .claim("email", "person@example.test").claim("name", "Test Person")
                .issueTime(Date.from(Instant.now())).expirationTime(Date.from(Instant.now().plusSeconds(300)));
        tweak.accept(claims);
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(keys.getFirst().getKeyID()).build(), claims.build());
        jwt.sign(new RSASSASigner(keys.getFirst()));
        return jwt.serialize();
    }

    /** An ID token signed with a key the provider doesn't publish. */
    public String idTokenSignedElsewhere(String audience, String nonce) throws Exception {
        var other = new RSAKeyGenerator(2048).keyID(keys.getFirst().getKeyID()).generate();
        var claims = new JWTClaimsSet.Builder().issuer(issuer).audience(audience).subject("subject-1").claim("nonce", nonce)
                .claim("email", "person@example.test").issueTime(Date.from(Instant.now())).expirationTime(Date.from(Instant.now().plusSeconds(300)));
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(other.getKeyID()).build(), claims.build());
        jwt.sign(new RSASSASigner(other));
        return jwt.serialize();
    }

    /** An ID token signed with the client secret (HS256): a key-confusion attempt the client must refuse. */
    public String idTokenSignedWithSecret(String audience, String nonce) throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer(issuer).audience(audience).subject("subject-1").claim("nonce", nonce)
                .claim("email", "person@example.test").issueTime(Date.from(Instant.now())).expirationTime(Date.from(Instant.now().plusSeconds(300)));
        var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims.build());
        jwt.sign(new MACSigner(java.util.Arrays.copyOf(clientSecret.getBytes(StandardCharsets.UTF_8), 32)));
        return jwt.serialize();
    }

    private void token(HttpExchange exchange) throws IOException {
        tokenCalls.incrementAndGet();
        if (!"POST".equals(exchange.getRequestMethod()) || !credentialsMatch(exchange.getRequestHeaders().getFirst("Authorization"))) {
            send(exchange, 401, "{\"error\":\"invalid_client\"}");
            return;
        }
        var form = query(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        Grant grant = form.get("code") == null ? null : codes.remove(form.get("code"));
        if (grant == null || !"authorization_code".equals(form.get("grant_type")) || !grant.redirectUri().equals(form.get("redirect_uri"))
                || !grant.clientId().equals(clientId) || form.get("code_verifier") == null
                || !grant.challenge().equals(challenge(form.get("code_verifier")))) {
            send(exchange, 400, "{\"error\":\"invalid_grant\"}");
            return;
        }
        try {
            String idToken = idToken(clientId, grant.nonce(), builder -> {
                builder.subject(grant.subject()).claim("email", grant.email()).claim("email_verified", true);
                grant.tweak().accept(builder);
            });
            send(exchange, 200, "{\"access_token\":\"stub-access\",\"token_type\":\"Bearer\",\"expires_in\":300,\"id_token\":\"" + idToken + "\"}");
        } catch (Exception failed) {
            send(exchange, 500, "{\"error\":\"server_error\"}");
        }
    }

    /** client_secret_basic as RFC 6749 §2.3.1 has it: both parts form-urlencoded before Base64. */
    private boolean credentialsMatch(String header) {
        if (header == null || !header.startsWith("Basic ")) return false;
        String decoded = new String(Base64.getDecoder().decode(header.substring(6)), StandardCharsets.UTF_8);
        int colon = decoded.indexOf(':');
        return colon > 0 && clientId.equals(URLDecoder.decode(decoded.substring(0, colon), StandardCharsets.UTF_8))
                && clientSecret.equals(URLDecoder.decode(decoded.substring(colon + 1), StandardCharsets.UTF_8));
    }

    static String challenge(String verifier) {
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static Map<String, String> query(String raw) {
        var out = new HashMap<String, String>();
        if (raw == null) return out;
        for (String pair : raw.split("&", -1)) {
            int eq = pair.indexOf('=');
            if (eq > 0) out.put(URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8),
                    URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8));
        }
        return out;
    }

    private static void send(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
