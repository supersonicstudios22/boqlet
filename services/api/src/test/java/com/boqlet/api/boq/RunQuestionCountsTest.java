package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/**
 * A run's question counts (review E-46, G-012): a question the firm's resolution settings answered is listed with the
 * run's questions but is answered, so `stats.questions` leaves it out; every blocking question is counted.
 */
class RunQuestionCountsTest {
    private static final ObjectMapper JSON = Lenient.mapper();

    @Test
    void aQuestionTheFirmsSettingsAnsweredIsNotOpen() throws Exception {
        var doc = JSON.readTree("""
                {"questions": [
                  {"id": "name:material:Brick", "blocking": true},
                  {"id": "unmatched:IfcSlab:Pad", "blocking": false},
                  {"id": "contradiction:volume:IfcWall:Party Wall", "blocking": false, "settingsAnswer": "geometry"},
                  {"id": "contradiction:thickness:IfcWall:Party Wall", "blocking": false, "settingsAnswer": "reported"}
                ]}
                """);

        assertThat(RunJob.QuestionCounts.of(doc)).isEqualTo(new RunJob.QuestionCounts(2, 1));
    }

    @Test
    void aRunWithoutQuestionsCountsNone() throws Exception {
        assertThat(RunJob.QuestionCounts.of(JSON.readTree("{}"))).isEqualTo(new RunJob.QuestionCounts(0, 0));
        // an explicit null is no answer
        assertThat(RunJob.QuestionCounts.of(JSON.readTree("""
                {"questions": [{"id": "q", "blocking": false, "settingsAnswer": null}]}
                """))).isEqualTo(new RunJob.QuestionCounts(1, 0));
    }
}
