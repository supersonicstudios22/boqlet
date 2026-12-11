package com.boqlet.api.project;

import com.boqlet.api.boq.Boqs;
import com.boqlet.api.boq.Runs;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.contract.model.CreateBoqRequest;
import com.boqlet.contract.model.RevisionInputsPartial;
import com.boqlet.contract.model.RevisionModelInput;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
class SampleProjects {
    private static final Logger LOG = LoggerFactory.getLogger(SampleProjects.class);
    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final Boqs boqs;
    private final Runs runs;
    private final SampleCatalogue catalogue;

    SampleProjects(JdbcTemplate database, TransactionTemplate transactions, Boqs boqs, Runs runs, SampleCatalogue catalogue) {
        this.database = database;
        this.transactions = transactions;
        this.boqs = boqs;
        this.runs = runs;
        this.catalogue = catalogue;
    }

    @Scheduled(fixedDelayString = "${BOQLET_SAMPLE_POLL_MS:2000}")
    void provision() {
        var ready = database.queryForList("""
                SELECT s.project_id FROM sample_projects s JOIN model_versions v ON v.id = s.model_version_id
                JOIN projects p ON p.id = s.project_id JOIN orgs o ON o.id = p.org_id
                WHERE s.run_id IS NULL AND s.fetched AND s.attempts < 5 AND s.available_at <= now()
                  AND v.status = 'ready' AND p.status = 'active' AND o.status = 'active'
                  -- P70: a sample of several models waits until each has finished parsing
                  AND NOT EXISTS (SELECT 1 FROM model_versions mv JOIN models m ON m.id = mv.model_id
                                  WHERE m.project_id = s.project_id AND mv.deleted_at IS NULL AND mv.status NOT IN ('ready', 'failed'))
                ORDER BY s.available_at, s.project_id LIMIT 10
                """, UUID.class);
        for (UUID project : ready) {
            try {
                transactions.executeWithoutResult(status -> createBoq(project));
            } catch (RuntimeException failure) {
                database.update("""
                        UPDATE sample_projects SET attempts = attempts + 1,
                            available_at = now() + ((attempts + 1) * interval '30 seconds')
                        WHERE project_id = ? AND run_id IS NULL
                        """, project);
                LOG.warn("Could not provision the sample BoQ in project {} ({})", project, failure.getClass().getSimpleName());
            }
        }
    }

    private void createBoq(UUID project) {
        database.query("""
                SELECT s.created_by, s.catalogue_id FROM sample_projects s
                WHERE s.project_id = ? AND s.run_id IS NULL AND s.available_at <= now() FOR NO KEY UPDATE OF s SKIP LOCKED
                """, (row, index) -> new Seed(row.getObject(1, UUID.class), row.getString(2)), project).stream().findFirst().ifPresent(seed -> {
            // Every model of the sample with its parsed version, in its discipline (P70: the clinic has two).
            var models = database.query("""
                    SELECT m.id, mv.id, m.discipline FROM models m JOIN model_versions mv ON mv.model_id = m.id
                    WHERE m.project_id = ? AND mv.status = 'ready' AND mv.deleted_at IS NULL AND NOT m.archived ORDER BY m.created_at, mv.number DESC
                    """, (row, index) -> new RevisionModelInput(row.getObject(1, UUID.class), row.getObject(2, UUID.class), row.getString(3)), project)
                    .stream().collect(java.util.stream.Collectors.toMap(RevisionModelInput::getModelId, m -> m, (a, b) -> a,
                            java.util.LinkedHashMap::new)).values().stream().toList();
            if (models.isEmpty()) throw new IllegalStateException("No parsed model in the sample.");
            var input = new RevisionInputsPartial().models(models);
            boolean duplex = "duplex".equals(seed.catalogueId());
            var entry = catalogue.entry(seed.catalogueId());
            String name = duplex ? "Duplex quantities" : (entry == null ? "Sample" : entry.name()) + " quantities";
            var boq = boqs.create(project, seed.actor(), new CreateBoqRequest(name).description(duplex ? DESCRIPTION : SAMPLE_DESCRIPTION).inputs(input));
            if (duplex) {
            // Review C-34 (DEC-59): one example answer, the sample's own (not the person's), and the party wall's
            // volume contradiction left open so the sample teaches it. Gap G-010: with the question it answers, as
            // an answer given in the app stores it; no run of the project asks it, so it can't be read from one.
            database.update("""
                    INSERT INTO decisions (id, project_id, question_id, kind, answer, question, note, decided_by)
                    VALUES (?, ?, ?, 'contradiction', CAST(? AS jsonb), CAST(? AS jsonb), ?, ?)
                    """, Ids.newId(), project, EXAMPLE_QUESTION_ID, "\"reported\"", EXAMPLE_QUESTION.toString(), EXAMPLE_NOTE,
                    SAMPLE_ACTOR);
            }
            var generated = runs.generateSample(boq.getCurrentRevision().getId(), seed.actor());
            database.update("UPDATE sample_projects SET run_id = ? WHERE project_id = ?", generated.getRun().getId(), project);
        });
    }

    /**
     * Gap G-010: the samples made before the example answer stored its question get it, so their Decisions page and
     * CSV read like the Questions tab too. Idempotent; a failure leaves them as they were and doesn't stop the API.
     */
    @EventListener(ApplicationReadyEvent.class)
    void completeEarlierExamples() {
        try {
            int updated = database.update("""
                    UPDATE decisions SET question = CAST(? AS jsonb)
                    WHERE decided_by = ? AND question_id = ? AND question IS NULL
                    """, EXAMPLE_QUESTION.toString(), SAMPLE_ACTOR, EXAMPLE_QUESTION_ID);
            if (updated > 0) LOG.info("Stored the question of {} earlier sample answer(s)", updated);
        } catch (RuntimeException failure) {
            LOG.warn("Could not complete the earlier sample answers ({})", failure.getClass().getSimpleName());
        }
    }

    /**
     * The question the sample's example answer answers, as the engine asks it on the Duplex (without the lines it
     * affects, which depend on the rule set); `engine/tests/test_sample_question.py` keeps the file equal to it.
     */
    static JsonNode exampleQuestion() {
        try (var input = new ClassPathResource("samples/duplex-example-question.json").getInputStream()) {
            return Lenient.mapper().readTree(input);
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        } catch (tools.jackson.core.JacksonException failure) {
            throw new UncheckedIOException(new IOException(failure));
        }
    }

    /** The system user that answers for the sample (migration V28): no credential, no membership. */
    static final UUID SAMPLE_ACTOR = UUID.fromString("00000000-0000-4000-8000-00000000b001");
    static final String EXAMPLE_QUESTION_ID = "contradiction:thickness:IfcWall:Party Wall - CMU Residential Unit Dimising Wall";
    private static final JsonNode EXAMPLE_QUESTION = exampleQuestion();
    private static final String DESCRIPTION = "A sample BoQ of the Duplex model. One question is left open on purpose: "
            + "the party wall's reported volume disagrees with its shape. Answer it to see what a decision changes.";
    private static final String EXAMPLE_NOTE = "An example answer from the sample, not from a person: the thickness "
            + "the model reports is taken. Change it and generate again to see what it moves.";

    private static final String SAMPLE_DESCRIPTION = "A sample BoQ of a public model, generated with the system's "
            + "\"As modelled\" rules. Open its questions to see what the engine could not decide on its own.";

    private record Seed(UUID actor, String catalogueId) {}
}
