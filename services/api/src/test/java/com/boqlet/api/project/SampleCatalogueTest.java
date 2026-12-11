package com.boqlet.api.project;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.contract.model.ProjectCreate;
import com.boqlet.contract.model.SampleCatalogueEntry;
import org.junit.jupiter.api.Test;

/**
 * P70: the sample catalogue is the allow-list of what the API fetches. Every fetched file is HTTPS, pinned by a
 * SHA-256 and a size; every entry is an id the contract knows; the bundled Duplex is accepted but not listed.
 */
class SampleCatalogueTest {
    private final SampleCatalogue catalogue = new SampleCatalogue();

    @Test
    void everyFetchedFileIsHttpsAndPinned() {
        for (var listed : catalogue.listed()) {
            var entry = catalogue.entry(listed.getId().getValue());
            assertThat(entry.files()).isNotEmpty();
            for (var file : entry.files()) {
                assertThat(file.bundled()).as(file.name()).isFalse();
                assertThat(file.url()).as(file.name()).startsWith("https://");
                assertThat(file.sha256()).as(file.name()).matches("[0-9a-f]{64}");
                assertThat(file.sizeBytes()).as(file.name()).isPositive();
                assertThat(file.discipline()).as(file.name()).isIn("architecture", "structure", "mep");
            }
            assertThat(listed.getCredit()).isNotBlank();
            assertThat(listed.getLicence()).isNotBlank();
            assertThat(listed.getLicenceUrl().getScheme()).isEqualTo("https");
        }
    }

    @Test
    void theListedEntriesAreTheContractsIdsWithoutTheDuplex() {
        assertThat(catalogue.listed()).extracting(e -> e.getId().getValue())
                .containsExactly("fzk_haus", "kit_office", "smiley_west", "gymzaal", "clinic", "esplanades");
        for (var id : ProjectCreate.SampleEnum.values()) assertThat(catalogue.entry(id.getValue())).as(id.getValue()).isNotNull();
        assertThat(catalogue.entry("duplex").files()).allMatch(SampleCatalogue.File::bundled);
        assertThat(SampleCatalogueEntry.IdEnum.values()).hasSameSizeAs(ProjectCreate.SampleEnum.values());
    }
}
