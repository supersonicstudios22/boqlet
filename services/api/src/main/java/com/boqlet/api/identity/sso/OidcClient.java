package com.boqlet.api.identity.sso;

import com.boqlet.api.db.Lenient;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.source.JWKSource;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.proc.DefaultJWTClaimsVerifier;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * OpenID Connect for an org's connection (review D-51): discovery, the authorization request (code flow with PKCE
 * S256, state and nonce), the code exchange at the token endpoint, and the ID token check. Discovery documents and key
 * sets are kept for an hour; a token signed with a key the cached set doesn't have fetches the set again (key rotation),
 * at most every 30 seconds per set. Asymmetric signatures only (RS, PS, ES): a token signed with a shared secret
 * (HS256, the client secret) or unsigned is refused.
 */
@Component
public class OidcClient {
    private static final Logger LOG = LoggerFactory.getLogger(OidcClient.class);
    private static final Duration CACHE = Duration.ofHours(1);
    private static final Duration REFRESH_GAP = Duration.ofSeconds(30);
    private static final Duration CLOCK_SKEW = Duration.ofSeconds(60);
    private static final Set<JWSAlgorithm> ALGORITHMS = Set.of(JWSAlgorithm.RS256, JWSAlgorithm.RS384, JWSAlgorithm.RS512,
            JWSAlgorithm.PS256, JWSAlgorithm.PS384, JWSAlgorithm.PS512, JWSAlgorithm.ES256, JWSAlgorithm.ES384, JWSAlgorithm.ES512);

    private final OutboundHttp http;
    private final ObjectMapper json;
    private final Clock clock;
    private final Map<String, Cached<Discovery>> discoveries = new ConcurrentHashMap<>();
    private final Map<String, Cached<JWKSet>> keySets = new ConcurrentHashMap<>();

    @Autowired
    OidcClient(OutboundHttp http, ObjectMapper json) {
        this(http, json, Clock.systemUTC());
    }

    OidcClient(OutboundHttp http, ObjectMapper json, Clock clock) {
        this.http = http;
        this.json = json;
        this.clock = clock;
    }

    /** Something an identity provider did wrong, or a check that failed; the reason is a short code, safe to log. */
    public static final class Refused extends Exception {
        private final String reason;

        Refused(String reason, String detail) {
            super(detail);
            this.reason = reason;
        }

        public String reason() {
            return reason;
        }
    }

    /** What the discovery document says (OpenID Connect Discovery 1.0 §3). */
    public record Discovery(String issuer, String authorizationEndpoint, String tokenEndpoint, String jwksUri,
                            List<String> tokenAuthMethods) {}

    /** The checked ID token's claims the sign-in uses. */
    public record Identity(String subject, String email, Boolean emailVerified, String name, String locale) {}

    private record Cached<T>(T value, Instant at) {}

    /** The issuer's discovery document; its `issuer` must be the configured one (a trailing slash aside). */
    public Discovery discover(String issuer) throws Refused {
        var cached = discoveries.get(issuer);
        if (cached != null && cached.at().plus(CACHE).isAfter(clock.instant())) return cached.value();
        String base = issuer.replaceAll("/+$", "");
        JsonNode document = fetchJson(base + "/.well-known/openid-configuration", "discovery");
        String declared = Lenient.text(document.path("issuer"), "");
        if (!declared.replaceAll("/+$", "").equals(base)) {
            throw new Refused("issuer_mismatch", "The discovery document names another issuer.");
        }
        var methods = new ArrayList<String>();
        document.path("token_endpoint_auth_methods_supported").forEach(method -> methods.add(Lenient.text(method)));
        var discovery = new Discovery(declared, text(document, "authorization_endpoint"), text(document, "token_endpoint"),
                text(document, "jwks_uri"), List.copyOf(methods));
        for (String endpoint : List.of(discovery.authorizationEndpoint(), discovery.tokenEndpoint(), discovery.jwksUri())) {
            try {
                http.check(endpoint);
            } catch (OutboundHttp.Failure refused) {
                throw new Refused("discovery_failed", "An endpoint in the discovery document can't be used: " + refused.getMessage());
            }
        }
        discoveries.put(issuer, new Cached<>(discovery, clock.instant()));
        return discovery;
    }

    /** The URL the browser opens (authorization code flow, PKCE S256). */
    public String authorizationUrl(Discovery discovery, String clientId, String redirectUri, String state, String nonce,
                                   String codeVerifier, String loginHint) {
        var query = new LinkedHashMap<String, String>();
        query.put("response_type", "code");
        query.put("client_id", clientId);
        query.put("redirect_uri", redirectUri);
        query.put("scope", "openid email profile");
        query.put("state", state);
        query.put("nonce", nonce);
        query.put("code_challenge", challenge(codeVerifier));
        query.put("code_challenge_method", "S256");
        if (loginHint != null) query.put("login_hint", loginHint);
        String endpoint = discovery.authorizationEndpoint();
        return endpoint + (endpoint.contains("?") ? "&" : "?") + form(query);
    }

    /**
     * Exchanges the code at the token endpoint and checks the ID token: signature with the issuer's keys, `iss`, `aud`
     * (and `azp` when there are several audiences or it is given), `exp` and `iat` (60 s of clock skew), `nonce`, `sub`.
     */
    public Identity exchange(Discovery discovery, String clientId, String clientSecret, String redirectUri, String code,
                             String codeVerifier, String nonce) throws Refused {
        var body = new LinkedHashMap<String, String>();
        body.put("grant_type", "authorization_code");
        body.put("code", code);
        body.put("redirect_uri", redirectUri);
        body.put("code_verifier", codeVerifier);
        String basic = null;
        // client_secret_basic is the default (OIDC Core §9); client_secret_post when that is all the provider offers.
        if (!discovery.tokenAuthMethods().isEmpty() && !discovery.tokenAuthMethods().contains("client_secret_basic")
                && discovery.tokenAuthMethods().contains("client_secret_post")) {
            body.put("client_id", clientId);
            body.put("client_secret", clientSecret);
        } else {
            basic = Base64.getEncoder().encodeToString((encode(clientId) + ":" + encode(clientSecret)).getBytes(StandardCharsets.UTF_8));
        }
        OutboundHttp.Answer answer;
        try {
            answer = http.postForm(discovery.tokenEndpoint(), form(body), basic);
        } catch (OutboundHttp.Failure failed) {
            throw new Refused("token_endpoint_unreachable", "The token endpoint couldn't be reached: " + failed.getMessage());
        }
        JsonNode tokens = parse(answer.body(), "token");
        if (answer.status() != 200) {
            // The provider's error code only (RFC 6749 §5.2); its description may repeat what was sent.
            LOG.warn("SSO token endpoint refused the code: HTTP {} {}", answer.status(), Lenient.text(tokens.path("error"), "?"));
            throw new Refused("code_refused", "The identity provider refused the authorization code.");
        }
        String idToken = Lenient.text(tokens.path("id_token"), "");
        if (idToken.isEmpty()) throw new Refused("no_id_token", "The token endpoint answered without an ID token.");
        return validate(discovery, clientId, idToken, nonce);
    }

    /** Checks an ID token (see {@link #exchange}). */
    public Identity validate(Discovery discovery, String clientId, String idToken, String nonce) throws Refused {
        var processor = new DefaultJWTProcessor<SecurityContext>();
        JWKSource<SecurityContext> keys = (selector, context) -> {
            List<JWK> found = selector.select(keySet(discovery.jwksUri(), false));
            return found.isEmpty() ? selector.select(keySet(discovery.jwksUri(), true)) : found;
        };
        processor.setJWSKeySelector(new JWSVerificationKeySelector<>(ALGORITHMS, keys));
        var verifier = new DefaultJWTClaimsVerifier<SecurityContext>(clientId,
                new JWTClaimsSet.Builder().issuer(discovery.issuer()).claim("nonce", nonce).build(), Set.of("sub", "iat", "exp"));
        verifier.setMaxClockSkew((int) CLOCK_SKEW.toSeconds());
        processor.setJWTClaimsSetVerifier(verifier);
        JWTClaimsSet claims;
        try {
            claims = processor.process(idToken, null);
        } catch (KeySetUnavailable unavailable) {
            throw new Refused("jwks_unreachable", "The identity provider's keys couldn't be read: " + unavailable.getMessage());
        } catch (java.text.ParseException | com.nimbusds.jose.proc.BadJOSEException | com.nimbusds.jose.JOSEException bad) {
            throw new Refused("id_token_invalid", "The ID token failed its checks.");
        }
        if (claims.getIssueTime().toInstant().isAfter(clock.instant().plus(CLOCK_SKEW))) {
            throw new Refused("id_token_invalid", "The ID token is issued in the future.");
        }
        Object azp = claims.getClaim("azp");
        if ((claims.getAudience().size() > 1 || azp != null) && !clientId.equals(azp)) {
            throw new Refused("id_token_invalid", "The ID token is for another client.");
        }
        try {
            String email = claims.getStringClaim("email");
            if (email == null || email.isBlank()) {
                // Entra ID sends the address as `preferred_username` unless the optional `email` claim is configured.
                String preferred = claims.getStringClaim("preferred_username");
                if (preferred != null && preferred.contains("@")) email = preferred;
            }
            String name = claims.getStringClaim("name");
            if (name == null || name.isBlank()) {
                name = String.join(" ", java.util.stream.Stream.of(claims.getStringClaim("given_name"), claims.getStringClaim("family_name"))
                        .filter(part -> part != null && !part.isBlank()).toList());
            }
            return new Identity(claims.getSubject(), email, claims.getBooleanClaim("email_verified"), name,
                    claims.getStringClaim("locale"));
        } catch (java.text.ParseException wrongType) {
            throw new Refused("id_token_invalid", "An ID token claim has the wrong type.");
        }
    }

    /** Forgets cached documents (tests; and an owner saving a connection reads discovery afresh). */
    public void forget(String issuer) {
        var discovery = discoveries.remove(issuer);
        if (discovery != null) keySets.remove(discovery.value().jwksUri());
    }

    private static final class KeySetUnavailable extends RuntimeException {
        KeySetUnavailable(String reason) {
            super(reason);
        }
    }

    private JWKSet keySet(String uri, boolean refresh) {
        var cached = keySets.get(uri);
        Instant now = clock.instant();
        boolean fresh = cached != null && cached.at().plus(CACHE).isAfter(now);
        boolean mayRefresh = cached == null || cached.at().plus(REFRESH_GAP).isBefore(now);
        if (fresh && !(refresh && mayRefresh)) return cached.value();
        if (cached != null && !mayRefresh) return cached.value();
        try {
            var answer = http.get(uri);
            if (answer.status() != 200) throw new KeySetUnavailable("HTTP " + answer.status());
            var set = JWKSet.parse(answer.body());
            keySets.put(uri, new Cached<>(set, now));
            return set;
        } catch (OutboundHttp.Failure | java.text.ParseException failed) {
            throw new KeySetUnavailable(failed.getMessage());
        }
    }

    private JsonNode fetchJson(String url, String what) throws Refused {
        OutboundHttp.Answer answer;
        try {
            answer = http.get(url);
        } catch (OutboundHttp.Failure failed) {
            throw new Refused("discovery_failed", "The " + what + " document couldn't be read: " + failed.getMessage());
        }
        if (answer.status() != 200) throw new Refused("discovery_failed", "The " + what + " document answered HTTP " + answer.status() + ".");
        return parse(answer.body(), what);
    }

    private JsonNode parse(String body, String what) throws Refused {
        try {
            JsonNode node = json.readTree(body);
            if (node == null || !node.isObject()) throw new Refused("invalid_answer", "The " + what + " answer isn't a JSON object.");
            return node;
        } catch (tools.jackson.core.JacksonException bad) {
            throw new Refused("invalid_answer", "The " + what + " answer isn't JSON.");
        }
    }

    private static String text(JsonNode document, String field) throws Refused {
        String value = Lenient.text(document.path(field), "");
        if (value.isBlank()) throw new Refused("discovery_failed", "The discovery document has no " + field + ".");
        return value;
    }

    static String challenge(String verifier) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String form(Map<String, String> values) {
        return values.entrySet().stream().map(entry -> encode(entry.getKey()) + "=" + encode(entry.getValue()))
                .collect(Collectors.joining("&"));
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
