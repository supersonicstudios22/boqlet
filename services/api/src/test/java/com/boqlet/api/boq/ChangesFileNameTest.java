package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;

/** Review E-12 (N-22): a change report's file names both runs it compares, so two reports of one day differ. */
class ChangesFileNameTest {
    private static final LocalDate TODAY = LocalDate.parse("2026-12-01");

    @Test
    void theNameCarriesBothRunsInUtc() {
        assertThat(BoqExports.changesFileName("P-01", "Main bill", "B", TODAY,
                OffsetDateTime.parse("2026-11-30T23:15:00-01:00"), OffsetDateTime.parse("2026-12-01T09:05:07Z")))
                .isEqualTo("P-01_Main_bill_RevB_2026-12-01_changes_run20261201-001500-20261201-090507.xlsx");
    }

    @Test
    void twoReportsOfOneVersionOnOneDayDiffer() {
        var to = OffsetDateTime.parse("2026-12-01T09:05:07Z");
        assertThat(BoqExports.changesFileName("P", "B", "A", TODAY, OffsetDateTime.parse("2026-11-28T10:00:00Z"), to))
                .isNotEqualTo(BoqExports.changesFileName("P", "B", "A", TODAY, OffsetDateTime.parse("2026-11-29T10:00:00Z"), to));
    }
}
