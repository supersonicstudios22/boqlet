package com.boqlet.api.audit;

import com.boqlet.api.http.DeniedAccess;
import com.boqlet.api.http.LogContext;
import com.boqlet.api.http.RequestContext;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Review D-49: a refused call ({@code 403}, {@code 404}) by a signed-in person leaves an {@code access.denied} audit row,
 * at most one a minute per person, method and route; the row counts the refusals it stands for ({@code count}). The row
 * belongs to no org (a cross-org probe must not show in the org it probed, and the person's own org learns nothing it
 * couldn't see): the platform admin's health page counts them. Only the route pattern and the resource type are kept,
 * never the ids tried.
 */
@Component
public class DeniedAccessAudit implements DeniedAccess {
    static final long WINDOW_MS = 60_000;
    private static final int MAX_KEYS = 10_000;

    private final AuditWriter audit;
    private final ObjectMapper json;
    private final Clock clock;
    private final Map<String, Window> windows = new ConcurrentHashMap<>();

    private record Window(long start, int count) {}

    @Autowired
    public DeniedAccessAudit(AuditWriter audit, ObjectMapper json) {
        this(audit, json, Clock.systemUTC());
    }

    DeniedAccessAudit(AuditWriter audit, ObjectMapper json, Clock clock) {
        this.audit = audit;
        this.json = json;
        this.clock = clock;
    }

    @Override
    public void denied(String method, String route, int status, String code) {
        UUID actor = LogContext.currentUser();
        if (actor == null || route == null) return;
        denied(actor, method, route, status, code);
    }

    void denied(UUID actor, String method, String route, int status, String code) {
        long now = clock.millis();
        String key = actor + " " + method + " " + route;
        if (windows.size() > MAX_KEYS) windows.entrySet().removeIf(e -> now - e.getValue().start() >= WINDOW_MS);
        var outcome = windows.compute(key, (k, w) -> w == null || now - w.start() >= WINDOW_MS
                ? new Window(now, 1) : new Window(w.start(), w.count() + 1));
        if (outcome.count() != 1) return;                         // already recorded in this minute
        var data = json.createObjectNode().put("method", method).put("route", route).put("status", status);
        if (code != null) data.put("code", code);
        audit.record(new RequestContext(actor, null, null, null), AuditWriter.ActorKind.USER, null, "access.denied",
                resource(route), null, data);
    }

    /** The resource type of a route: its first segment after the API prefix ({@code boqs}, {@code orgs}). */
    static String resource(String route) {
        String path = route.startsWith("/api/v1/") ? route.substring("/api/v1/".length()) : route.replaceFirst("^/", "");
        int slash = path.indexOf('/');
        String first = slash < 0 ? path : path.substring(0, slash);
        return first.isBlank() ? "api" : first;
    }
}
