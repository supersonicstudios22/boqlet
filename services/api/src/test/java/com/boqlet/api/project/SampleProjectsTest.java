package com.boqlet.api.project;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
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
        assertThat(Lenient.text(question.path("id"))).isEqualTo(SampleProjects.EXAMPLE_QUESTION_ID);
        assertThat(Lenient.text(question.path("kind"))).isEqualTo("contradiction");
        assertThat(Lenient.text(question.path("code"))).isEqualTo("question.contradiction");
        assertThat(Lenient.text(question.path("params").path("quantity"))).isEqualTo("thickness");
        assertThat(Lenient.text(question.path("message"))).isNotBlank();
        assertThat(Lenient.text(question.path("answer").path("kind"))).isEqualTo("choice");
        var reported = new ArrayList<String>();
        question.path("answer").path("options").forEach(option -> {
            if (Lenient.text(option.path("value")).equals("reported")) reported.add(Lenient.text(option.path("label")));
        });
        assertThat(reported).singleElement().asString().isNotBlank();
        assertThat(question.has("affectedLines")).as("the lines depend on the rule set; a run names them").isFalse();
    }
}
