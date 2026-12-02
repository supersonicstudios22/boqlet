package com.boqlet.api.project;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import org.junit.jupiter.api.Test;

/**
 * Gap G-010: the sample's example answer stores the question it answers, so the Decisions page writes the
 * question's sentence and the option's label instead of the raw id and "reported". The file's equality with the
 * engine's question is `engine/tests/test_sample_question.py`; the stored decision is checked by `projects.test.ts`.
 */
class SampleProjectsTest {
    @Test
    void theExampleAnswerCarriesTheQuestionItAnswers() {
        var question = SampleProjects.exampleQuestion();
        assertThat(question.path("id").asText()).isEqualTo(SampleProjects.EXAMPLE_QUESTION_ID);
        assertThat(question.path("kind").asText()).isEqualTo("contradiction");
        assertThat(question.path("code").asText()).isEqualTo("question.contradiction");
        assertThat(question.path("params").path("quantity").asText()).isEqualTo("thickness");
        assertThat(question.path("message").asText()).isNotBlank();
        assertThat(question.path("answer").path("kind").asText()).isEqualTo("choice");
        var reported = new ArrayList<String>();
        question.path("answer").path("options").forEach(option -> {
            if (option.path("value").asText().equals("reported")) reported.add(option.path("label").asText());
        });
        assertThat(reported).singleElement().asString().isNotBlank();
        assertThat(question.has("affectedLines")).as("the lines depend on the rule set; a run names them").isFalse();
    }
}
