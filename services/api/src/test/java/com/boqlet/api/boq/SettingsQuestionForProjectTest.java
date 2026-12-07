package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * A question listed again from the one stored with the project's decision (review G-105): one the firm's resolution
 * settings had answered is listed as the project's question, without `settingsAnswer`; any other is listed as asked.
 */
class SettingsQuestionForProjectTest {
    private static final ObjectMapper JSON = Lenient.mapper();

    @Test
    void aQuestionTheFirmsSettingsAnsweredIsListedAsTheProjects() throws Exception {
        var stored = (ObjectNode) JSON.readTree("""
                {"id": "contradiction:volume:IfcWall:Party Wall", "kind": "contradiction", "blocking": false,
                 "guids": ["a", "b"], "occurrences": 2, "code": "question.settings_answered",
                 "params": {"count": 2, "ifcClass": "IfcWall", "typeName": "Party Wall", "quantity": "volume", "answer": "geometry"},
                 "message": "2 x IfcWall 'Party Wall': the volume measured from the geometry is used, as your firm's resolution settings say. Change it for this project?",
                 "answer": {"kind": "choice", "options": [{"value": "reported"}, {"value": "geometry"}]},
                 "suggestion": "geometry", "settingsAnswer": "geometry"}
                """);
        var before = stored.deepCopy();

        var listed = Decisions.forProject(stored);

        assertThat(listed.has("settingsAnswer")).isFalse();
        assertThat(Lenient.text(listed.path("code"))).isEqualTo("question.settings_for_project");
        assertThat(Lenient.text(listed.path("message")))
                .isEqualTo("2 x IfcWall 'Party Wall': your firm's resolution settings use the volume measured from the geometry. Which should this project use?");
        // the same question: its id (rule 9), params, choices, elements and the firm's answer as the suggestion
        for (String field : new String[] {"id", "kind", "blocking", "guids", "occurrences", "params", "answer", "suggestion"}) {
            assertThat(listed.get(field)).as(field).isEqualTo(before.get(field));
        }
        // the decision's stored question is not changed (the decision's own sentence stays as asked)
        assertThat(stored).isEqualTo(before);
    }

    @Test
    void anyOtherQuestionIsListedAsAsked() throws Exception {
        var stored = (ObjectNode) JSON.readTree("""
                {"id": "contradiction:volume:IfcWall:Party Wall", "kind": "contradiction", "blocking": false,
                 "code": "question.contradiction", "message": "Which should we use?", "suggestion": "reported", "settingsAnswer": null}
                """);
        var before = stored.deepCopy();

        assertThat(Decisions.forProject(stored)).isEqualTo(before);
    }
}
