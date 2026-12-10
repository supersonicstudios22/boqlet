package com.boqlet.api.boq;

import com.boqlet.api.billing.PlatformConfig;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.library.Library;
import com.boqlet.api.library.PresetCatalog;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.NameProposal;
import com.boqlet.contract.model.NameProposals;
import com.boqlet.contract.model.NameProposalsSources;
import com.boqlet.contract.model.ProposalSourceState;
import com.boqlet.contract.model.ProposeNameTermsRequest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Terms proposed for an unknown name (reviews D-06b, D-07): bSDD's classes and the operator's name suggester,
 * each only where the platform admin allowed it (review E-29, D210) and the org opted in, mapped to the project's own terms by the engine (`name-proposals`).
 * Proposals are returned, never applied: a person picks one as an answer. With both opt-ins off nothing
 * leaves boqlet. bSDD answers are cached per name for 30 days; a source that fails is `unavailable` and the
 * rest still answers.
 */
@Service
public class NameProposalService {
    private static final Logger LOG = LoggerFactory.getLogger(NameProposalService.class);
    private static final Map<String, String> CATEGORY = Map.of("type_name", "element_type", "space_name", "space", "material", "material", "layer_material", "material");

    private final JdbcTemplate database;
    private final StoredJson json;
    private final ProjectAccess projects;
    private final PresetCatalog presets;
    private final Library library;
    private final WorkerClient worker;
    private final BsddSearch bsdd;
    private final NameSuggester suggester;
    private final PlatformConfig platform;

    NameProposalService(JdbcTemplate database, StoredJson json, ProjectAccess projects, PresetCatalog presets, Library library,
                        WorkerClient worker, BsddSearch bsdd, NameSuggester suggester, PlatformConfig platform) {
        this.platform = platform;
        this.database = database;
        this.json = json;
        this.projects = projects;
        this.presets = presets;
        this.library = library;
        this.worker = worker;
        this.bsdd = bsdd;
        this.suggester = suggester;
    }

    private record EngineAnswer(List<NameProposal> proposals) {}

    public NameProposals propose(UUID projectId, UUID actor, ProposeNameTermsRequest request) {
        var project = projects.require(projectId, actor);
        String field = request.getField().getValue();
        String raw = request.getRaw() == null ? "" : request.getRaw().strip();
        if (raw.isEmpty() || raw.length() > 500) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "Give the name as the model writes it (1 to 500 characters).", Map.of());
        }
        String category = CATEGORY.get(field);
        JsonNode settings = json.read(database.queryForObject("SELECT settings::text FROM orgs WHERE id = ?", String.class,
                project.getOrgId()), JsonNode.class);
        // Review E-29 (D210): a source is asked only when the platform admin allows it and the org opted in.
        var platform = this.platform.read();
        boolean bsddOn = Lenient.asBoolean(settings.path("bsddLookup"), false) && platform.bsddLookupAllowed();
        boolean aiOn = Lenient.asBoolean(settings.path("aiNameSuggestions"), false) && platform.nameSuggestionsAllowed();

        var sources = new NameProposalsSources(
                platform.bsddLookupAllowed() ? ProposalSourceState.OFF : ProposalSourceState.NOT_ALLOWED,
                platform.nameSuggestionsAllowed() ? ProposalSourceState.OFF : ProposalSourceState.NOT_ALLOWED);
        List<Map<String, Object>> classes = List.of();
        if (bsddOn) {
            var cached = cached(raw);
            if (cached != null) {
                classes = cached;
                sources.setBsdd(ProposalSourceState.CACHED);
            } else if (raw.length() < 2) {
                sources.setBsdd(ProposalSourceState.USED); // bSDD needs two characters; nothing to ask
            } else {
                try {
                    classes = bsdd.classes(raw).stream().limit(50).map(NameProposalService::asMap).toList();
                    store(raw, classes);
                    sources.setBsdd(ProposalSourceState.USED);
                } catch (Exception failure) {
                    if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
                    LOG.warn("bSDD lookup failed: {}", failure.toString());
                    sources.setBsdd(ProposalSourceState.UNAVAILABLE);
                }
            }
        }
        List<Map<String, Object>> suggestions = List.of();
        if (aiOn && !suggester.configured()) sources.setAi(ProposalSourceState.UNCONFIGURED);
        else if (aiOn) {
            try {
                var terms = library.termsOf(project.getOrgId(), projectId, category).stream().limit(1000)
                        .map(t -> new NameSuggester.Term(t.getId(), t.getLabel())).toList();
                suggestions = suggester.suggest(raw, field, category, terms).stream().map(s -> {
                    var m = new LinkedHashMap<String, Object>();
                    m.put("term", s.term());
                    if (s.confidence() != null) m.put("confidence", s.confidence());
                    if (s.reason() != null) m.put("reason", s.reason());
                    return (Map<String, Object>) m;
                }).toList();
                sources.setAi(ProposalSourceState.USED);
            } catch (Exception failure) {
                if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
                LOG.warn("the name suggester failed: {}", failure.toString());
                sources.setAi(ProposalSourceState.UNAVAILABLE);
            }
        }
        if (classes.isEmpty() && suggestions.isEmpty()) return new NameProposals(List.of(), sources);
        var dictionaries = presets.dictionaries(project.getOrgId(), projectId, project.getDefaults().getDictionaryVersionIds(),
                project.getProjectDictionaryId()).stream().map(PresetCatalog.Version::doc).toList();
        var answer = worker.rpc("name-proposals", Map.of("dictionaries", dictionaries, "field", field, "raw", raw,
                "bsdd", classes, "ai", suggestions), EngineAnswer.class);
        return new NameProposals(answer == null || answer.proposals() == null ? List.of() : answer.proposals(), sources);
    }

    private static Map<String, Object> asMap(BsddSearch.BsddClass c) {
        var m = new LinkedHashMap<String, Object>();
        m.put("name", c.name());
        m.put("uri", c.uri());
        if (c.code() != null) m.put("code", c.code());
        if (c.dictionary() != null) m.put("dictionary", c.dictionary());
        m.put("relatedIfcEntityNames", c.relatedIfcEntityNames());
        return m;
    }

    private static String key(String raw) { return raw.toLowerCase(Locale.ROOT); }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> cached(String raw) {
        return database.query("""
                SELECT result::text FROM name_lookups WHERE source = 'bsdd' AND query = ? AND fetched_at > now() - interval '30 days'
                """, (row, index) -> (List<Map<String, Object>>) json.read(row.getString(1), List.class), key(raw))
                .stream().findFirst().orElse(null);
    }

    private void store(String raw, List<Map<String, Object>> classes) {
        database.update("""
                INSERT INTO name_lookups (source, query, result) VALUES ('bsdd', ?, CAST(? AS jsonb))
                ON CONFLICT (source, query) DO UPDATE SET result = excluded.result, fetched_at = now()
                """, key(raw), json.tree(new ArrayList<>(classes)).toString());
    }
}
