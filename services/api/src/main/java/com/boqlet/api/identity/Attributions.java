package com.boqlet.api.identity;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.Attribution;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Where a visitor came from, as the page's own URL said (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`,
 * `ref`): sent by the sign-up and contact forms, never read from a cookie. Stored as a JSON object of the values that
 * were given (`users.signup_attribution`, `contact_messages.attribution`); each at most 100 characters
 * (`400 invalid_body` past it), without control characters, blank ones left out.
 */
public final class Attributions {
    public static final int MAX_LENGTH = 100;

    private Attributions() {}

    /** The JSON to store for these values, or null when none was given. */
    public static String json(String utmSource, String utmMedium, String utmCampaign, String utmContent, String ref) {
        var values = new LinkedHashMap<String, String>();
        put(values, "utmSource", utmSource);
        put(values, "utmMedium", utmMedium);
        put(values, "utmCampaign", utmCampaign);
        put(values, "utmContent", utmContent);
        put(values, "ref", ref);
        if (values.isEmpty()) return null;
        ObjectNode node = Lenient.mapper().createObjectNode();
        values.forEach(node::put);
        return node.toString();
    }

    public static String json(Attribution attribution) {
        if (attribution == null) return null;
        return json(attribution.getUtmSource(), attribution.getUtmMedium(), attribution.getUtmCampaign(), attribution.getUtmContent(),
                attribution.getRef());
    }

    /** The stored JSON as the contract's `Attribution`, or null. */
    public static Attribution read(String json) {
        if (json == null || json.isBlank()) return null;
        JsonNode node = Lenient.mapper().readTree(json);
        if (!node.isObject()) return null;
        return new Attribution().utmSource(text(node, "utmSource")).utmMedium(text(node, "utmMedium"))
                .utmCampaign(text(node, "utmCampaign")).utmContent(text(node, "utmContent")).ref(text(node, "ref"));
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isString() ? value.stringValue() : null;
    }

    private static void put(Map<String, String> values, String field, String raw) {
        if (raw == null) return;
        String value = raw.strip();
        if (value.isEmpty()) return;
        if (value.length() > MAX_LENGTH || value.chars().anyMatch(Character::isISOControl)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "Each attribution value is at most 100 characters.",
                    Map.of("field", "attribution." + field));
        }
        values.put(field, value);
    }
}
