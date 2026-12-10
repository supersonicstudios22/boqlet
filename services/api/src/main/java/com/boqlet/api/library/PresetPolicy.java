package com.boqlet.api.library;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.PresetKind;
import com.boqlet.contract.model.PresetLayer;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Review D-29 (LEAD-015): the org's policy of which presets a BoQ or a project's defaults may choose, per kind
 * (`OrgSettings.presetPolicy`): `any` (the default), `firm` (the org's own presets, company or project, no system
 * preset) or `listed` (only the presets named). A policy isn't retroactive: what a BoQ or project already uses keeps
 * working, only a new choice is checked (`409 preset_not_allowed`). The sample project is exempt (its examples are its content).
 */
@Service
public class PresetPolicy {
    private static final Set<String> MODES = Set.of("any", "firm", "listed");

    private final JdbcTemplate database;
    private final StoredJson json;
    private final PresetCatalog catalog;

    PresetPolicy(JdbcTemplate database, StoredJson json, PresetCatalog catalog) {
        this.database = database;
        this.json = json;
        this.catalog = catalog;
    }

    /** The settings key of a kind: `ruleSet`, `classification`, `dictionary`, `federation`, `resolution`. */
    public static String key(PresetKind kind) {
        return kind == PresetKind.RULE_SET ? "ruleSet" : kind.getValue();
    }

    /** The org's policy (an empty object when none is set). */
    public JsonNode of(UUID org) {
        String raw = database.queryForObject("SELECT (settings->'presetPolicy')::text FROM orgs WHERE id = ?", String.class, org);
        return raw == null ? json.object(Map.of()) : json.read(raw, JsonNode.class);
    }

    /** Whether the policy lets a new choice take this preset. */
    public static boolean allows(JsonNode policy, PresetCatalog.Head head) {
        JsonNode rule = policy.path(key(head.kind()));
        return switch (Lenient.text(rule.path("allow"), "any")) {
            case "firm" -> head.layer() != PresetLayer.SYSTEM;
            case "listed" -> {
                for (JsonNode id : rule.path("presetIds")) if (Lenient.text(id).equals(head.id().toString())) yield true;
                yield false;
            }
            default -> true;
        };
    }

    /**
     * Refuses the versions in `chosen` that aren't in `already` (what the BoQ or project used before) and that the
     * org's policy doesn't allow: `409 preset_not_allowed`, naming the preset, its kind and the policy.
     */
    public void checkNew(UUID org, Collection<UUID> chosen, Collection<UUID> already) {
        JsonNode policy = of(org);
        if (policy.isEmpty()) return;
        var before = new HashSet<UUID>(already);
        for (UUID version : chosen) {
            if (version == null || before.contains(version)) continue;
            var head = catalog.head(catalog.version(version).preset());
            if (allows(policy, head)) continue;
            String mode = Lenient.text(policy.path(key(head.kind())).path("allow"));
            throw new ApiException(HttpStatus.CONFLICT, "preset_not_allowed",
                    "\"" + head.name() + "\" isn't one of the " + head.kind().getValue().replace('_', ' ')
                            + (mode.equals("firm") ? " presets of this organisation" : " presets this organisation allows") + ".",
                    Map.of("presetId", head.id(), "name", head.name(), "kind", head.kind().getValue(), "allow", mode));
        }
    }

    /**
     * Checks and normalises a policy an org settings PATCH sends: a known mode per kind, `presetIds` only with
     * `listed`, each a system preset or this org's of that kind. Returns the cleaned policy.
     */
    public JsonNode validate(UUID org, JsonNode policy) {
        if (policy == null || policy.isNull()) return null;
        if (!policy.isObject()) throw invalid("The preset policy is an object per preset kind.");
        var cleaned = json.object(Map.of());
        for (var entry : policy.properties()) {
            PresetKind kind = Arrays.stream(PresetKind.values()).filter(k -> key(k).equals(entry.getKey())).findFirst()
                    .orElseThrow(() -> invalid("Unknown preset kind in the policy: " + entry.getKey() + "."));
            String mode = Lenient.text(entry.getValue().path("allow"), "");
            if (!MODES.contains(mode)) throw invalid("A preset policy allows any, firm or listed presets.");
            if (mode.equals("any")) continue;
            var rule = cleaned.putObject(entry.getKey());
            rule.put("allow", mode);
            if (mode.equals("listed")) {
                var ids = rule.putArray("presetIds");
                var seen = new LinkedHashSet<String>();
                for (JsonNode id : entry.getValue().path("presetIds")) seen.add(Lenient.text(id));
                if (seen.isEmpty()) throw invalid("List at least one preset, or allow any.");
                if (seen.size() > 200) throw invalid("A policy lists at most 200 presets per kind.");
                for (String id : seen) {
                    UUID preset;
                    try {
                        preset = UUID.fromString(id);
                    } catch (IllegalArgumentException bad) {
                        throw invalid("A listed preset id is not valid.");
                    }
                    if (!Boolean.TRUE.equals(database.queryForObject("""
                            SELECT EXISTS (SELECT 1 FROM presets WHERE id = ? AND kind = ? AND (layer = 'system' OR org_id = ?))
                            """, Boolean.class, preset, kind.getValue(), org))) {
                        throw invalid("A listed preset isn't a " + kind.getValue().replace('_', ' ') + " of this organisation's Library.");
                    }
                    ids.add(id);
                }
            }
        }
        return cleaned;
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", message, Map.of("field", "presetPolicy"));
    }
}
