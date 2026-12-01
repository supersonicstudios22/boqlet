package com.boqlet.api.identity.sso;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Locale;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The backend's calls to an org's identity provider (review D-51): discovery, JWKS and the token endpoint. An org owner
 * chooses the issuer, so every URL is checked before it is called: https only, no user info, and no host that resolves
 * to a loopback, private, link-local or otherwise internal address (the API must not become a way into the pilot's
 * networks). Redirects are not followed, connecting times out after 5 s and the whole answer after 10 s, and an answer
 * over 1 MiB is refused. `BOQLET_SSO_ALLOW_LOCAL_HTTP=true` (tests and the local stack only) also allows http and https
 * to loopback hosts. Nothing here logs a request body or a token.
 */
@Component
public class OutboundHttp {
    static final int MAX_BYTES = 1024 * 1024;
    private static final Set<String> LOOPBACK_NAMES = Set.of("localhost", "127.0.0.1", "[::1]", "::1");

    private final HttpClient client;
    private final boolean allowLocal;

    @Autowired
    OutboundHttp(@Value("${BOQLET_SSO_ALLOW_LOCAL_HTTP:false}") boolean allowLocal) {
        this.allowLocal = allowLocal;
        this.client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build();
    }

    /** A failed call: the reason is safe to log and to show (no URL query, no body). */
    public static final class Failure extends Exception {
        Failure(String reason) {
            super(reason);
        }
    }

    public record Answer(int status, String body) {}

    /** The URL when it may be called, else {@link Failure}. Resolves the host (a name that doesn't resolve fails). */
    public URI check(String url) throws Failure {
        URI uri;
        try {
            uri = new URI(url);
        } catch (URISyntaxException | NullPointerException bad) {
            throw new Failure("not a URL");
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        String host = uri.getHost();
        if (host == null || host.isBlank() || uri.getRawUserInfo() != null || uri.getRawFragment() != null) {
            throw new Failure("not an absolute URL");
        }
        boolean loopbackName = LOOPBACK_NAMES.contains(host.toLowerCase(Locale.ROOT));
        if (!scheme.equals("https") && !(allowLocal && loopbackName && scheme.equals("http"))) {
            throw new Failure("only https URLs are allowed");
        }
        InetAddress[] addresses;
        try {
            addresses = InetAddress.getAllByName(host);
        } catch (UnknownHostException unknown) {
            throw new Failure("the host doesn't resolve");
        }
        for (InetAddress address : addresses) {
            if (internal(address) && !(allowLocal && address.isLoopbackAddress())) {
                throw new Failure("the host is an internal address");
            }
        }
        return uri;
    }

    public Answer get(String url) throws Failure {
        return send(HttpRequest.newBuilder(check(url)).GET().header("Accept", "application/json"));
    }

    /** A form POST (`application/x-www-form-urlencoded`), with HTTP Basic credentials when given. */
    public Answer postForm(String url, String form, String basicCredentials) throws Failure {
        var request = HttpRequest.newBuilder(check(url)).POST(HttpRequest.BodyPublishers.ofString(form))
                .header("Content-Type", "application/x-www-form-urlencoded").header("Accept", "application/json");
        if (basicCredentials != null) request.header("Authorization", "Basic " + basicCredentials);
        return send(request);
    }

    private Answer send(HttpRequest.Builder request) throws Failure {
        try {
            HttpResponse<InputStream> response = client.send(request.timeout(Duration.ofSeconds(10)).build(),
                    HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = response.body()) {
                return new Answer(response.statusCode(), read(body));
            }
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
            throw new Failure("interrupted");
        } catch (java.net.http.HttpTimeoutException slow) {
            throw new Failure("timed out");
        } catch (IOException unreachable) {
            throw new Failure("unreachable");
        }
    }

    private static String read(InputStream body) throws IOException, Failure {
        var out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n; (n = body.read(buffer)) > 0; ) {
            if (out.size() + n > MAX_BYTES) throw new Failure("the answer is too large");
            out.write(buffer, 0, n);
        }
        return out.toString(StandardCharsets.UTF_8);
    }

    /** Loopback, private (RFC 1918, RFC 4193), link-local, shared (RFC 6598), unspecified or multicast. */
    static boolean internal(InetAddress address) {
        if (address.isLoopbackAddress() || address.isAnyLocalAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return true;
        byte[] bytes = address.getAddress();
        if (address instanceof Inet4Address) {
            int first = bytes[0] & 0xff, second = bytes[1] & 0xff;
            return first == 0 || (first == 100 && second >= 64 && second < 128) || (first == 169 && second == 254)
                    || (first == 192 && second == 0 && (bytes[2] & 0xff) == 0) || first >= 240;
        }
        if (address instanceof Inet6Address) {
            return (bytes[0] & 0xfe) == 0xfc; // fc00::/7, unique local
        }
        return false;
    }
}
