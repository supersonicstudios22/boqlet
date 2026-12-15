package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/** The module's emails read from its own texts (`mail/pricing_*.properties`): English and Serbian as before, German, Croatian. */
class VendorMailTextsTest {
    private final ObjectMapper json = Lenient.mapper();
    private final VendorMail mail = new VendorMail(null, null, "https://booqlet.test", true);

    @Test
    void aSubmittedOfferAndADeclineInEveryLanguage() throws Exception {
        var offer = json.readTree("{\"vendor\":\"Beton AG\",\"request\":\"Walls\",\"total\":\"1200.00\",\"currency\":\"EUR\"}");
        assertThat(mail.submitted("en", offer).subject()).isEqualTo("New offer: Beton AG · Walls");
        assertThat(mail.submitted("en", offer).body()).isEqualTo("Beton AG submitted an offer on \"Walls\", total 1200.00 EUR.");
        assertThat(mail.submitted("sr-Latn", offer).body()).isEqualTo("Beton AG je poslao ponudu za „Walls”, ukupno 1200.00 EUR.");
        assertThat(mail.submitted("de-AT", offer).body()).isEqualTo("Beton AG hat ein Angebot zu „Walls“ abgegeben, Summe 1200.00 EUR.");
        assertThat(mail.submitted("hr", json.readTree("{\"vendor\":\"Beton\",\"request\":\"Zidovi\"}")).body())
                .isEqualTo("Beton je poslao ponudu za „Zidovi”.");
        var declined = json.readTree("{\"vendor\":\"Beton AG\",\"request\":\"Walls\",\"reason\":\"Too busy\"}");
        assertThat(mail.declined("en", declined).body()).isEqualTo("Beton AG declined \"Walls\": Too busy");
        assertThat(mail.declined("sr", declined).subject()).isEqualTo("Beton AG ne daje ponudu · Walls");
        assertThat(mail.declined("fr", declined).subject()).isEqualTo("Beton AG declined · Walls");
    }
}
