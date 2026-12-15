package com.boqlet.api.identity;

import com.boqlet.api.audit.AuditWriter;
import java.util.Map;
import org.springframework.stereotype.Component;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * What the human check's verdict means for a public form (sign-up, the contact form; security.md "Human check"):
 *
 * - `OFF`: no provider configured (`BOQLET_HUMAN_CHECK=off`); the form token, the hidden field and throttling decide.
 * - `PASSED` / `FAILED`: the provider's verdict. A missing answer is FAILED: fail closed once the operator turned it on.
 * - `UNCHECKED`: the provider couldn't be reached (timeout, network, its 5xx, or our own key refused). The request is
 *   let through so an outage at the provider doesn't lock everyone out, under the caller's stricter limit
 *   (`UNCHECKED_PER_HOUR` per source address) and written to the audit log (`human_check.unavailable`, no org), so
 *   the operator sees it on the platform's log and in the server log.
 */
@Component
public class HumanVerification {
    /** Requests a source address may send in an hour while the provider can't be reached. */
    public static final int UNCHECKED_PER_HOUR = 3;

    public enum Outcome { OFF, PASSED, FAILED, UNCHECKED }

    private final HumanCheck check;
    private final AuditWriter audit;

    public HumanVerification(HumanCheck check, AuditWriter audit) {
        this.check = check;
        this.audit = audit;
    }

    public boolean enabled() {
        return check.enabled();
    }

    /** `form`: which public form asks (`sign_up`, `contact`), for the audit row. */
    public Outcome verify(String form, String response, String remoteAddress) {
        if (!check.enabled()) return Outcome.OFF;
        return switch (check.verify(response, remoteAddress)) {
            case PASSED -> Outcome.PASSED;
            case FAILED -> Outcome.FAILED;
            case UNAVAILABLE -> {
                audit.record(null, AuditWriter.ActorKind.SYSTEM, null, "human_check.unavailable", "platform", null,
                        JsonNodeFactory.instance.objectNode().put("form", form).put("provider", check.provider()));
                yield Outcome.UNCHECKED;
            }
        };
    }

    /** The stored form of an outcome: `off`, `passed` or `unavailable` (a FAILED request is never stored). */
    public static String stored(Outcome outcome) {
        return Map.of(Outcome.OFF, "off", Outcome.PASSED, "passed", Outcome.UNCHECKED, "unavailable").getOrDefault(outcome, "off");
    }
}
