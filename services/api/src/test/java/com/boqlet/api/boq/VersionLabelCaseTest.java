package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-077 (BR-26): a version label that differs from another of the BoQ only by letter case is the same label, for
 * the check that answers {@code 409 label_taken} and the automatic label of the next working version, and in the
 * database (`boq_revision_label_once`, V63). A version that had such a label before V63 keeps it, marked
 * `label_case_duplicate` and left out of the index.
 */
@SpringBootTest(properties = {"boqlet.auth.invitation-secret=version-label-case-test-secret-2026"})
@Testcontainers
@DirtiesContext
class VersionLabelCaseTest {
    @Container static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired JdbcTemplate db;
    @Autowired Boqs boqs;
    @Autowired org.springframework.transaction.support.TransactionTemplate transaction;

    @Test
    void aLabelThatDiffersOnlyByCaseIsTaken() {
        UUID boq = aBoqWithVersions("A", "B", "C", "Tender-Ω");
        UUID working = db.queryForObject("SELECT current_revision_id FROM boqs WHERE id = ?", UUID.class, boq);

        assertThat(boqs.labelTaken(boq, working, "C")).isTrue();
        assertThat(boqs.labelTaken(boq, working, "c")).as("'c' beside 'C'").isTrue();
        assertThat(boqs.labelTaken(boq, working, "TENDER-Ω")).isTrue();
        assertThat(boqs.labelTaken(boq, working, "D")).isFalse();
        assertThat(boqs.labelTaken(boq, working, "Working")).as("its own label").isFalse();
        assertThat(boqs.labelTaken(boq, null, "working")).isTrue();
        assertThat(boqs.labelTaken(aBoqWithVersions("A"), null, "c")).as("another BoQ's labels don't count").isFalse();

        // The database refuses what the check would have let through in a race.
        assertThatThrownBy(() -> db.update("UPDATE boq_revisions SET label = 'c' WHERE id = ?", working)).isInstanceOf(DuplicateKeyException.class);
        // A pair from before the index stays readable and out of its way.
        db.update("UPDATE boq_revisions SET label = 'c', label_case_duplicate = true WHERE id = ?", working);
        assertThat(boqs.labelTaken(boq, null, "c")).isTrue();
    }

    /** A BoQ with a saved version per label and a working version labelled "Working". */
    private UUID aBoqWithVersions(String... labels) {
        UUID user = UUID.randomUUID(), org = UUID.randomUUID(), project = UUID.randomUUID(), boq = UUID.randomUUID(), working = UUID.randomUUID();
        String tag = org.toString().substring(0, 8);
        db.update("INSERT INTO users (id, auth_subject, email, name) VALUES (?, ?, ?, 'Label Lead')", user, "label-" + tag, "label-" + tag + "@example.test");
        db.update("INSERT INTO orgs (id, name, slug) VALUES (?, 'Label Firm', ?)", org, "label-" + tag);
        db.update("INSERT INTO projects (id, org_id, name, currency, unit_system, locale) VALUES (?, ?, 'Labels', 'EUR', 'metric', 'en')", project, org);
        transaction.executeWithoutResult(status -> {      // the BoQ and its working version refer to each other
            db.update("INSERT INTO boqs (id, project_id, name, current_revision_id, created_by) VALUES (?, ?, 'Tender', ?, ?)", boq, project, working, user);
            int number = 1;
            for (String label : labels) {
                db.update("INSERT INTO boq_revisions (id, boq_id, number, label, status, inputs) VALUES (?, ?, ?, ?, 'issued', '{}')",
                        UUID.randomUUID(), boq, number++, label);
            }
            db.update("INSERT INTO boq_revisions (id, boq_id, number, label, inputs) VALUES (?, ?, ?, 'Working', '{}')", working, boq, number);
        });
        return boq;
    }
}
