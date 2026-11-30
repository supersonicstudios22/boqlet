package com.boqlet.api.billing;

import com.boqlet.api.http.ApiError;
import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;

public final class LimitReached extends RuntimeException {
    final UUID org;
    final UUID actor;
    final String key;
    final BigDecimal current;
    final BigDecimal maximum;

    LimitReached(UUID org, UUID actor, String key, BigDecimal current, BigDecimal maximum) {
        super("The plan limit has been reached.");
        this.org = org;
        this.actor = actor;
        this.key = key;
        this.current = current;
        this.maximum = maximum;
    }

    ApiError body() {
        // Review D-14: who was counted, since making someone else an owner counts their orgs, not the caller's.
        if (key.equals("ownedOrgsPerUser") && actor != null) {
            return new ApiError("limit_reached", getMessage(), Map.of("limit", key, "current", current, "max", maximum,
                    "userId", actor.toString()));
        }
        return new ApiError("limit_reached", getMessage(), Map.of("limit", key, "current", current, "max", maximum));
    }
}
