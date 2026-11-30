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
}
