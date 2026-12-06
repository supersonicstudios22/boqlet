package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * QA BUG-040: only the workbook frozen with a saved version is `issued_boq_xlsx`. A saved version's working workbook
 * (or its issue workbook with the Calculation), written on demand from the same run, was recorded as issued too:
 * listed as "BoQ (saved)", never purged, part of the org's data export. The saved version's files in the real flow:
 * `tests/scenarios/versions.test.ts` (review C-22).
 */
class WorkbookKindTest {
    @Test
    void onlyTheFileFrozenWithASavedVersionIsTheIssuedWorkbook() {
        assertThat(BoqExports.workbookKind(true, BoqExports.ISSUE, false)).isEqualTo("issued_boq_xlsx");
        assertThat(BoqExports.workbookKind(true, BoqExports.WORKING, false)).as("a saved version's working workbook").isEqualTo("boq_xlsx");
        assertThat(BoqExports.workbookKind(true, BoqExports.ISSUE, true)).as("a saved version's issue workbook with the Calculation").isEqualTo("boq_xlsx");
        assertThat(BoqExports.workbookKind(false, BoqExports.WORKING, false)).isEqualTo("boq_xlsx");
        assertThat(BoqExports.workbookKind(false, BoqExports.ISSUE, false)).as("a working version's issue workbook").isEqualTo("boq_xlsx");
    }
}
