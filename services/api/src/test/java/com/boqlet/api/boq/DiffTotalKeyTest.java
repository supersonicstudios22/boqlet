package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Review G-004: a ready change report's count under the Changes tab's filters is read once and kept; its key names
 * every filter that narrows the count, so two filters never share a count.
 */
class DiffTotalKeyTest {
    private static final UUID DIFF = UUID.randomUUID();

    private static String key(String change, String minimum, String groupBy, String group) {
        return Diffs.totalKey(DIFF, change, minimum == null ? null : new BigDecimal(minimum), groupBy, group, null);
    }

    @Test
    void everyFilterThatNarrowsTheCountIsInItsKey() {
        var keys = List.of(key(null, null, null, null), key("added", null, null, null), key("changed", null, null, null),
                key(null, "1", null, null), key(null, "2.5", null, null), key(null, "1", "s", "01"), key(null, "1", "s", "02"),
                key(null, "1", "t", "01"), key(null, "1", "s", ""));
        assertThat(keys).doesNotHaveDuplicates().doesNotContainNull();
        assertThat(Diffs.totalKey(UUID.randomUUID(), null, null, null, null, null)).isNotEqualTo(key(null, null, null, null));
    }

    @Test
    void whatDoesNotNarrowTheCountShares() {
        // The threshold by its value; a grouping without a group filters nothing.
        assertThat(key(null, "1", null, null)).isEqualTo(key(null, "1.0", null, null)).isEqualTo(key(null, "1", "s", null));
    }

    @Test
    void aPickedElementsLinesAreNotKept() {
        assertThat(Diffs.totalKey(DIFF, null, null, null, null, List.of("a", "b"))).isNull();
        assertThat(Diffs.totalKey(DIFF, null, null, null, null, List.of())).isEqualTo(key(null, null, null, null));
    }
}
