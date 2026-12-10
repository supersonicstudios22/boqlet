package com.boqlet.api.scim;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.TextInput;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;

/** Review D-51: SCIM 2.0's names and the request parsing Users and Groups share (RFC 7643, RFC 7644). */
final class Scim {
    static final String USER = "urn:ietf:params:scim:schemas:core:2.0:User";
    static final String GROUP = "urn:ietf:params:scim:schemas:core:2.0:Group";
    static final String LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
    static final String ERROR = "urn:ietf:params:scim:api:messages:2.0:Error";
    static final String CONFIG = "urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig";
    static final int MAX_PAGE = 200;
    private static final String UNIQUENESS = "uniqueness";
    private static final String MUTABILITY = "mutability";
    private static final Pattern FILTER = Pattern.compile("^\\s*([A-Za-z][A-Za-z0-9._]*)\\s+eq\\s+\"((?:[^\"\\\\]|\\\\.)*)\"\\s*$",
            Pattern.CASE_INSENSITIVE);

    private Scim() {}

    /** A refusal in SCIM's shape (RFC 7644 §3.12): status, `scimType`, `detail`, and boqlet's `code`. */
    static final class Failure extends RuntimeException {
        final HttpStatus status;
        final String scimType;
        final String code;

        Failure(HttpStatus status, String scimType, String code, String detail) {
            super(detail);
            this.status = status;
            this.scimType = scimType;
            this.code = code;
        }
    }

    static Failure invalid(String scimType, String detail) {
        return new Failure(HttpStatus.BAD_REQUEST, scimType, "invalid_body", detail);
    }

    static Failure notFound() {
        return new Failure(HttpStatus.NOT_FOUND, null, "not_found", ApiException.NOT_FOUND_MESSAGE);
    }

    static Failure uniqueness(String detail) {
        return new Failure(HttpStatus.CONFLICT, UNIQUENESS, "already_exists", detail);
    }

    /** `400 mutability`: an attribute boqlet doesn't let an identity provider change (the address). */
    static Failure immutable(String detail) {
        return new Failure(HttpStatus.BAD_REQUEST, MUTABILITY, "invalid_body", detail);
    }

    /** `attribute eq "value"` with one of the attributes (any case), or null for no filter; else `400 invalidFilter`. */
    record Filter(String attribute, String value) {}

    static Filter filter(String text, Set<String> attributes) {
        if (text == null || text.isBlank()) return null;
        var match = FILTER.matcher(text);
        if (match.matches()) {
            String attribute = match.group(1).toLowerCase(Locale.ROOT);
            if (attributes.contains(attribute)) {
                return new Filter(attribute, match.group(2).replace("\\\"", "\"").replace("\\\\", "\\"));
            }
        }
        throw invalid("invalidFilter", "Only `" + String.join("`, `", attributes) + " eq \"…\"` filters are supported.");
    }

    /** A boolean as identity providers send it: `true`, or the string `"True"` (Entra ID). */
    static boolean bool(JsonNode value) {
        if (value != null && value.isBoolean()) return value.booleanValue();
        if (value != null && value.isString()) {
            String text = Lenient.textValue(value).strip().toLowerCase(Locale.ROOT);
            if (text.equals("true")) return true;
            if (text.equals("false")) return false;
        }
        throw invalid("invalidValue", "`active` is true or false.");
    }

    /** A text attribute: at most `max` characters, the name rule for names (TF-176); null when absent or null. */
    static String text(JsonNode value, String field, int max, boolean name) {
        if (value == null || value.isNull() || value.isMissingNode()) return null;
        if (!value.isString()) throw invalid("invalidValue", "`" + field + "` is a string.");
        String text = Lenient.textValue(value).strip();
        if (text.length() > max) throw invalid("invalidValue", "`" + field + "` is at most " + max + " characters.");
        try {
            return name ? TextInput.name(text, "name") : text;
        } catch (ApiException unsafe) {
            throw invalid("invalidValue", "`" + field + "` holds a character a name can't hold.");
        }
    }

    static UUID id(String value) {
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException | NullPointerException notOurs) {
            throw notFound();
        }
    }

    /** The attribute a PATCH path names, without the core schema's URN prefix, lower case. */
    static String path(String path, String schema) {
        String lower = path.strip().toLowerCase(Locale.ROOT);
        String prefix = schema.toLowerCase(Locale.ROOT) + ":";
        return lower.startsWith(prefix) ? lower.substring(prefix.length()) : lower;
    }

    static String op(JsonNode operation) {
        String op = Lenient.text(operation.path("op"), "").toLowerCase(Locale.ROOT);
        if (!Set.of("add", "replace", "remove").contains(op)) throw invalid("invalidSyntax", "`op` is add, replace or remove.");
        return op;
    }

    static JsonNode operations(JsonNode body) {
        JsonNode operations = body == null ? null : body.get("Operations");
        if (operations == null || !operations.isArray()) throw invalid("invalidSyntax", "A PATCH body has `Operations`.");
        if (operations.size() > 1000) throw invalid("tooMany", "At most 1,000 operations a request.");
        return operations;
    }
}
