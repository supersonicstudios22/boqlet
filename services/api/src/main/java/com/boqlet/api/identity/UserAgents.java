package com.boqlet.api.identity;

/**
 * The coarse place of a session (review D-13): the browser and operating system named by its
 * User-Agent, for the takeover question ("Chrome on Windows"). Names only, no versions and no IP
 * geolocation; either is null when the User-Agent doesn't say.
 */
public final class UserAgents {
    private UserAgents() {}

    public record Client(String browser, String os) {
        static final Client UNKNOWN = new Client(null, null);
    }

    public static Client client(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) return Client.UNKNOWN;
        String ua = userAgent.length() > 512 ? userAgent.substring(0, 512) : userAgent;
        return new Client(browser(ua), os(ua));
    }

    private static String browser(String ua) {
        // Order matters: Edge and Opera say "Chrome" too, Chrome says "Safari", iOS browsers say "Safari".
        if (ua.contains("Edg/") || ua.contains("EdgA/") || ua.contains("EdgiOS/")) return "Edge";
        if (ua.contains("OPR/") || ua.contains("Opera")) return "Opera";
        if (ua.contains("SamsungBrowser/")) return "Samsung Internet";
        if (ua.contains("Firefox/") || ua.contains("FxiOS/")) return "Firefox";
        if (ua.contains("Chrome/") || ua.contains("CriOS/") || ua.contains("Chromium/")) return "Chrome";
        if (ua.contains("Safari/") && ua.contains("Version/")) return "Safari";
        return null;
    }

    private static String os(String ua) {
        if (ua.contains("Windows")) return "Windows";
        if (ua.contains("iPhone") || ua.contains("iPad") || ua.contains("iPod")) return "iOS";
        if (ua.contains("Android")) return "Android";
        if (ua.contains("CrOS")) return "ChromeOS";
        if (ua.contains("Mac OS X") || ua.contains("Macintosh")) return "macOS";
        if (ua.contains("Linux")) return "Linux";
        return null;
    }
}
