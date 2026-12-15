package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.Attribution;
import org.junit.jupiter.api.Test;

/** Sign-up attribution without cookies: what is kept of a page's utm_* and ref values. No database. */
class AttributionsTest {
    @Test
    void theGivenValuesAreKeptStrippedAndBlankOnesLeftOut() {
        String json = Attributions.json(" linkedin ", "social", "", null, "partner-1");
        assertThat(json).isEqualTo("{\"utmSource\":\"linkedin\",\"utmMedium\":\"social\",\"ref\":\"partner-1\"}");
        Attribution read = Attributions.read(json);
        assertThat(read.getUtmSource()).isEqualTo("linkedin");
        assertThat(read.getUtmMedium()).isEqualTo("social");
        assertThat(read.getUtmCampaign()).isNull();
        assertThat(read.getRef()).isEqualTo("partner-1");
    }

    @Test
    void nothingGivenIsNothingStored() {
        assertThat(Attributions.json(null, " ", "", null, null)).isNull();
        assertThat(Attributions.json((Attribution) null)).isNull();
        assertThat(Attributions.json(new Attribution())).isNull();
        assertThat(Attributions.read(null)).isNull();
        assertThat(Attributions.read("[]")).isNull();
    }

    @Test
    void aValueOverAHundredCharactersOrWithControlCharactersIsRefused() {
        assertThat(Attributions.json("x".repeat(100), null, null, null, null)).contains("x".repeat(100));
        assertThatThrownBy(() -> Attributions.json(null, null, "x".repeat(101), null, null))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.body().code()).isEqualTo("invalid_body");
                    assertThat(e.body().details()).containsEntry("field", "attribution.utmCampaign");
                });
        assertThatThrownBy(() -> Attributions.json(new Attribution().ref("a\nb")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().details()).containsEntry("field", "attribution.ref"));
    }
}
