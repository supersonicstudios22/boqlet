package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.worker.StorageGrants;
import org.junit.jupiter.api.Test;

/** Review D-50: an export job may write the file of its format, so every format the API offers has its extension. */
class ExportGrantTest {
    @Test
    void everyExportFormatHasTheExtensionItsJobWrites() {
        assertThat(StorageGrants.EXPORT_EXTENSIONS).containsOnlyKeys(BoqExports.FORMATS.keySet().toArray(String[]::new));
        BoqExports.FORMATS.forEach((format, kind) ->
                assertThat("." + StorageGrants.EXPORT_EXTENSIONS.get(format)).as(format).isEqualTo(kind.extension()));
    }
}
