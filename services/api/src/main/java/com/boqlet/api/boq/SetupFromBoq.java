package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.library.Library;
import com.boqlet.api.library.PresetCatalog;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.*;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The setup wizard's "Start from a BoQ you made" (F16, review D-39): the three setup drafts from a BoQ of the org.
 * A kind the org has is continued; otherwise it is created from the BoQ's inputs (the rule set as a patch, the
 * classification and dictionary as copies). The project's name answers become entries of the dictionary's draft.
 * Nothing is published.
 */
@Service
class SetupFromBoq {
    private static final List<OrgRole> GOVERNANCE = List.of(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.LIBRARY_EDITOR);
    private final BoqAccess access;
    private final OrgAccess orgs;
    private final Library library;
    private final PresetCatalog catalog;
    private final Decisions decisions;
    private final JdbcTemplate database;
    private final StoredJson json;

    SetupFromBoq(BoqAccess access, OrgAccess orgs, Library library, PresetCatalog catalog, Decisions decisions,
                 JdbcTemplate database, StoredJson json) {
        this.access = access;
        this.orgs = orgs;
        this.library = library;
        this.catalog = catalog;
        this.decisions = decisions;
        this.database = database;
        this.json = json;
    }

    @Transactional
    public SetupFromBoq200Response start(UUID org, UUID actor, SetupFromBoqRequest request) {
        orgs.lock(org, actor, GOVERNANCE.toArray(OrgRole[]::new));             // as PUT /orgs/{id}/setup: 403 otherwise
        var scope = access.bill(request.getBoqId(), actor);                       // 404 for a BoQ they can't see
        if (!org.equals(scope.project().getOrgId())) throw BoqAccess.missing("boq");
        var inputs = scope.revision().inputs();
        var names = request.getNames();
        var created = new ArrayList<SetupFromBoq200Response.CreatedEnum>();

        UUID rules = existing(org, PresetKind.RULE_SET);
        if (rules == null) {
            rules = create(org, actor, PresetKind.RULE_SET, name(names == null ? null : names.getRuleSet(), "Our measuring rules"),
                    PresetCreateStart.ModeEnum.PATCH, inputs.getRuleSetVersionId());
            created.add(SetupFromBoq200Response.CreatedEnum.RULE_SET);
        }
        UUID items = existing(org, PresetKind.CLASSIFICATION);
        if (items == null) {
            var first = inputs.getClassificationVersionIds().stream().findFirst().orElse(null);
            items = create(org, actor, PresetKind.CLASSIFICATION, name(names == null ? null : names.getClassification(), "Our item list"),
                    first == null ? PresetCreateStart.ModeEnum.EMPTY : PresetCreateStart.ModeEnum.COPY, first);
            created.add(SetupFromBoq200Response.CreatedEnum.CLASSIFICATION);
        }
        UUID dictionary = existing(org, PresetKind.DICTIONARY);
        if (dictionary == null) {
            UUID own = inputs.getDictionaryVersionIds().stream()
                    .filter(id -> catalog.head(catalog.version(id).preset()).layer() != PresetLayer.SYSTEM).findFirst().orElse(null);
            dictionary = create(org, actor, PresetKind.DICTIONARY, name(names == null ? null : names.getDictionary(), "Our names"),
                    own == null ? PresetCreateStart.ModeEnum.EMPTY : PresetCreateStart.ModeEnum.COPY, own);
            created.add(SetupFromBoq200Response.CreatedEnum.DICTIONARY);
        }
        int answers = addAnswers(dictionary, actor, scope.project().getId());
        return new SetupFromBoq200Response(rules, items, dictionary, created, answers);
    }

    /** The org's own preset of a kind (not a project's, not archived): continued, as the wizard does. */
    private UUID existing(UUID org, PresetKind kind) {
        return database.query("""
                SELECT id FROM presets WHERE org_id = ? AND kind = ? AND layer = 'org' AND NOT archived ORDER BY created_at LIMIT 1
                """, (row, i) -> row.getObject(1, UUID.class), org, kind.getValue()).stream().findFirst().orElse(null);
    }

    private UUID create(UUID org, UUID actor, PresetKind kind, String name, PresetCreateStart.ModeEnum mode, UUID from) {
        var start = new PresetCreateStart(mode);
        if (from != null) start.fromVersionId(from);
        return library.create(org, actor, new PresetCreate(kind, name, start)).getId();
    }

    private static String name(String given, String fallback) {
        return given == null || given.isBlank() ? fallback : given.trim();
    }

    /** The project's name answers as entries of the dictionary's draft (a promotion's entries, unpublished). */
    private int addAnswers(UUID dictionary, UUID actor, UUID project) {
        var found = decisions.nameEntries(project, actor, OffsetDateTime.now(ZoneOffset.UTC));
        if (found.isEmpty()) return 0;
        var head = catalog.head(dictionary);
        UUID current = head.draft() != null ? head.draft() : head.published();
        ObjectNode doc = current == null ? null : catalog.version(current).doc().deepCopy();
        if (doc == null) return 0;
        var byId = new LinkedHashMap<String, JsonNode>();
        for (JsonNode entry : doc.path("entries")) byId.put(Lenient.text(entry.path("id")), entry);
        found.forEach(entry -> byId.put(Lenient.text(entry.path("id")), entry));
        var list = doc.putArray("entries");
        byId.values().forEach(list::add);
        library.save(dictionary, actor, new SaveDraftRequest().doc(json.read(doc.toString(), Object.class)), null);
        return found.size();
    }
}
