package com.boqlet.api.scim;

import com.boqlet.api.billing.LimitReached;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.LogContext;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Locale;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * Review D-51: SCIM 2.0 for an org's identity provider (Entra ID, Okta). Every call is authenticated by the org's SCIM
 * token and acts on that org only; there is no session and no Origin check (`RequestPaths.scim`). Answers are
 * `application/scim+json`; errors carry SCIM's `status`, `scimType` and `detail` and boqlet's `code` and `message`.
 */
@RestController
@RequestMapping("/api/v1/scim/v2")
class ScimController {
    static final MediaType SCIM = MediaType.parseMediaType("application/scim+json");

    private final ScimTokens tokens;
    private final ScimUsers users;
    private final ScimGroups groups;
    private final ObjectMapper json;

    ScimController(ScimTokens tokens, ScimUsers users, ScimGroups groups, ObjectMapper json) {
        this.tokens = tokens;
        this.users = users;
        this.groups = groups;
        this.json = json;
    }

    @GetMapping("/ServiceProviderConfig")
    ResponseEntity<JsonNode> config(HttpServletRequest request) {
        caller(request);
        ObjectNode config = json.createObjectNode();
        config.putArray("schemas").add(Scim.CONFIG);
        config.putObject("patch").put("supported", true);
        config.putObject("bulk").put("supported", false).put("maxOperations", 0).put("maxPayloadSize", 0);
        config.putObject("filter").put("supported", true).put("maxResults", Scim.MAX_PAGE);
        config.putObject("changePassword").put("supported", false);
        config.putObject("sort").put("supported", false);
        config.putObject("etag").put("supported", false);
        config.putArray("authenticationSchemes").addObject().put("type", "oauthbearertoken").put("name", "OAuth Bearer Token")
                .put("description", "The organisation's SCIM token, made in Settings > Sign-in.").put("primary", true);
        return ok(config);
    }

    @GetMapping("/Users")
    ResponseEntity<JsonNode> listUsers(HttpServletRequest request, @RequestParam(required = false) String filter,
                                       @RequestParam(defaultValue = "1") int startIndex, @RequestParam(defaultValue = "100") int count) {
        return ok(users.list(caller(request).org(), filter, startIndex, count));
    }

    @PostMapping("/Users")
    ResponseEntity<JsonNode> createUser(HttpServletRequest request, @RequestBody JsonNode body) {
        return ResponseEntity.status(HttpStatus.CREATED).contentType(SCIM).body(users.create(caller(request), body));
    }

    @GetMapping("/Users/{id}")
    ResponseEntity<JsonNode> getUser(HttpServletRequest request, @PathVariable String id) {
        return ok(users.get(caller(request).org(), id));
    }

    @PutMapping("/Users/{id}")
    ResponseEntity<JsonNode> replaceUser(HttpServletRequest request, @PathVariable String id, @RequestBody JsonNode body) {
        return ok(users.replace(caller(request), id, body));
    }

    @PatchMapping("/Users/{id}")
    ResponseEntity<JsonNode> patchUser(HttpServletRequest request, @PathVariable String id, @RequestBody JsonNode body) {
        return ok(users.patch(caller(request), id, body));
    }

    @DeleteMapping("/Users/{id}")
    ResponseEntity<Void> deleteUser(HttpServletRequest request, @PathVariable String id) {
        users.delete(caller(request), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/Groups")
    ResponseEntity<JsonNode> listGroups(HttpServletRequest request, @RequestParam(required = false) String filter,
                                        @RequestParam(defaultValue = "1") int startIndex, @RequestParam(defaultValue = "100") int count,
                                        @RequestParam(required = false) String excludedAttributes) {
        return ok(groups.list(caller(request).org(), filter, startIndex, count, withMembers(excludedAttributes)));
    }

    @PostMapping("/Groups")
    ResponseEntity<JsonNode> createGroup(HttpServletRequest request, @RequestBody JsonNode body) {
        return ResponseEntity.status(HttpStatus.CREATED).contentType(SCIM).body(groups.create(caller(request), body));
    }

    @GetMapping("/Groups/{id}")
    ResponseEntity<JsonNode> getGroup(HttpServletRequest request, @PathVariable String id,
                                      @RequestParam(required = false) String excludedAttributes) {
        return ok(groups.get(caller(request).org(), id, withMembers(excludedAttributes)));
    }

    @PutMapping("/Groups/{id}")
    ResponseEntity<JsonNode> replaceGroup(HttpServletRequest request, @PathVariable String id, @RequestBody JsonNode body) {
        return ok(groups.replace(caller(request), id, body));
    }

    @PatchMapping("/Groups/{id}")
    ResponseEntity<Void> patchGroup(HttpServletRequest request, @PathVariable String id, @RequestBody JsonNode body) {
        groups.patch(caller(request), id, body);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/Groups/{id}")
    ResponseEntity<Void> deleteGroup(HttpServletRequest request, @PathVariable String id) {
        groups.delete(caller(request), id);
        return ResponseEntity.noContent().build();
    }

    private ScimTokens.Caller caller(HttpServletRequest request) {
        var caller = tokens.authenticate(request.getHeader(HttpHeaders.AUTHORIZATION)).orElseThrow(() ->
                new Scim.Failure(HttpStatus.UNAUTHORIZED, null, "unauthenticated", "A valid SCIM token is required."));
        LogContext.org(caller.org());
        return caller;
    }

    private static boolean withMembers(String excluded) {
        return excluded == null || !excluded.toLowerCase(Locale.ROOT).contains("members");
    }

    private static ResponseEntity<JsonNode> ok(JsonNode body) {
        return ResponseEntity.ok().contentType(SCIM).body(body);
    }

    @ExceptionHandler(Scim.Failure.class)
    ResponseEntity<JsonNode> failure(Scim.Failure failure) {
        return error(failure.status, failure.scimType, failure.code, failure.getMessage());
    }

    /** A refusal from the shared rules (`last_owner`, `org_suspended`, a name with a control character). */
    @ExceptionHandler(ApiException.class)
    ResponseEntity<JsonNode> refused(ApiException failure) {
        return error(failure.status(), failure.status() == HttpStatus.BAD_REQUEST ? "invalidValue" : null,
                failure.body().code(), failure.body().message());
    }

    @ExceptionHandler(LimitReached.class)
    ResponseEntity<JsonNode> limit(LimitReached failure) {
        return error(HttpStatus.CONFLICT, null, "limit_reached", "The organisation's plan has no free seat.");
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
    ResponseEntity<JsonNode> unreadable(Exception failure) {
        return error(HttpStatus.BAD_REQUEST, "invalidSyntax", "invalid_body", "The request isn't valid SCIM JSON.");
    }

    private ResponseEntity<JsonNode> error(HttpStatus status, String scimType, String code, String detail) {
        ObjectNode body = json.createObjectNode();
        body.putArray("schemas").add(Scim.ERROR);
        body.put("status", String.valueOf(status.value()));
        if (scimType != null) body.put("scimType", scimType);
        body.put("detail", detail).put("code", code).put("message", detail);
        return ResponseEntity.status(status).contentType(SCIM).body(body);
    }
}
