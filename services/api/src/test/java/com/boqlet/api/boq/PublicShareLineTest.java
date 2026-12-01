package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

/** A line as a share link shows it: what the public may see (BR-56), with the engine's display values (review D-09). */
class PublicShareLineTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    void aSharedLineKeepsItsDisplayValuesAndDropsTheTeamsNotes() throws Exception {
        var stored = (ObjectNode) JSON.readTree("""
                {"key": "k", "ruleId": "r", "ruleKind": "item", "description": "Slab", "unit": "m2", "quantity": 11.47,
                 "display": {"unit": "ft2", "quantity": 123.46}, "source": "measured", "keys": {}, "codes": {}, "tags": [],
                 "notes": ["for the team"], "trace": {"formula": "net_area", "params": {}, "elements": []}}
                """);

        var shared = PublicShares.publicLine(stored, 3, false, true, new String[0], true);

        assertThat(shared.get("display")).isEqualTo(JSON.readTree("{\"unit\": \"ft2\", \"quantity\": 123.46}"));
        assertThat(shared.path("unit").asText()).isEqualTo("m2");
        assertThat(shared.path("quantity").asDouble()).isEqualTo(11.47);
        assertThat(shared.get("notes")).isEmpty();
        assertThat(shared.path("sortIndex").asInt()).isEqualTo(3);
    }

    @Test
    void aMetricLineHasNoDisplayValues() throws Exception {
        var stored = (ObjectNode) JSON.readTree("""
                {"key": "k", "ruleId": "r", "ruleKind": "item", "description": "Slab", "unit": "m2", "quantity": 11.47,
                 "source": "measured", "keys": {}, "codes": {}, "tags": [], "notes": [],
                 "trace": {"formula": "net_area", "params": {}, "elements": []}}
                """);

        assertThat(PublicShares.publicLine(stored, 0, true, true, new String[0], true).has("display")).isFalse();
    }

    /** Review E-28: a trace element names its model by its place in the share, never by the model version id. */
    @Test
    void aTraceElementNamesItsModelByItsPlace() throws Exception {
        String first = "9b1c0d6e-0000-4000-8000-000000000001";
        String unknown = "9b1c0d6e-0000-4000-8000-000000000009";
        var stored = (ObjectNode) JSON.readTree("""
                {"key": "k", "ruleId": "r", "ruleKind": "item", "description": "Slab", "unit": "m2", "quantity": 2,
                 "source": "measured", "keys": {}, "codes": {}, "tags": [], "notes": [],
                 "trace": {"formula": "net_area", "params": {}, "elements": [
                   {"guid": "a", "quantity": 1, "model": "%s"}, {"guid": "b", "quantity": 1, "model": "%s"}]}}
                """.formatted(first, unknown));

        var summary = PublicShares.publicLine(stored.deepCopy(), 0, false, true, new String[0], true, java.util.Map.of(first, "1"));
        assertThat(summary.path("trace").path("elements").get(0).path("model").asText()).isEqualTo("1");
        assertThat(summary.path("trace").path("elements").get(1).has("model")).isFalse();
        var detail = PublicShares.publicLine(stored.deepCopy(), 0, true, true, new String[0], true, java.util.Map.of(first, "1"));
        assertThat(detail.toString()).doesNotContain(first).doesNotContain(unknown);
        assertThat(detail.path("trace").path("elements").get(0).path("model").asText()).isEqualTo("1");
    }
}
