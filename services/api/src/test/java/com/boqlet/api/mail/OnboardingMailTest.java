package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** The getting-started emails' words (F13): every step in every language, one link into the app, the opt-out last. */
class OnboardingMailTest {
    private static final String APP = "https://booqlet.test";
    private static final String OPT_OUT = APP + "/unsubscribe/abc.onboarding.def";

    private static EmailDelivery.Text render(String locale, int step, String variant, String name, String signature) {
        return OnboardingMail.render(MailTexts.of(locale), step, variant, name, "Studio Nord", APP, "studio-nord", signature, OPT_OUT);
    }

    @Test
    void everyStepRendersInEveryLanguage() {
        for (String language : MailTexts.LANGUAGES) {
            for (int step : Onboarding.DAYS) {
                for (String variant : new String[] {null, "stuck"}) {
                    var text = render(language, step, variant, "Ana Kovač", "Ana, boqlet");
                    String where = language + " d" + step + " " + variant;
                    assertThat(text.subject()).as(where).isNotBlank().doesNotContain("{").doesNotContain("| boqlet");
                    assertThat(text.body()).as(where).doesNotContain("{").doesNotContain("}")
                            .contains("Ana,").doesNotContain("Kovač")
                            .contains(APP + "/studio-nord/")
                            .contains("\n\nAna, boqlet\n\n-- \n")
                            .endsWith(OPT_OUT).contains("Studio Nord");
                }
            }
        }
    }

    @Test
    void theEnglishFirstEmailReadsAsWritten() {
        var text = render("en", 0, null, "Ana Kovač", "Ana from boqlet");
        assertThat(text.subject()).isEqualTo("Your first BoQ in 15 minutes");
        assertThat(text.body()).startsWith("Hi Ana,\n\nThanks for trying boqlet.")
                .contains("\n1. Open Projects and choose \"Import a sample project\".\n2. Open its BoQ")
                .contains("\n\nImport a sample project: " + APP + "/studio-nord/projects\n\nAna from boqlet\n\n-- \n")
                .endsWith("You get these tips because you started Studio Nord on boqlet. Stop them with one click: " + OPT_OUT);
    }

    @Test
    void eachEmailHasItsOwnLink() {
        assertThat(render("en", 1, null, "Ana", "").body()).contains("Upload your model: " + APP + "/studio-nord/projects/new")
                .contains("- Revit: " + APP + "/en/blog/revit-ifc-export-for-quantities\n")
                .contains("- Archicad: " + APP + "/en/blog/archicad-ifc-translator-for-quantities\n");
        assertThat(render("de", 1, null, "Ana", "").body()).contains(APP + "/de/blog/revit-ifc-export-for-quantities");
        assertThat(render("en", 5, null, "Ana", "").body()).contains("Open the Library: " + APP + "/studio-nord/library");
        assertThat(render("en", 8, null, "Ana", "").body()).contains("Upload a new version: " + APP + "/studio-nord/projects\n");
    }

    @Test
    void dayThreeHasAVariantForAnOrgWithoutABoq() {
        assertThat(render("en", 3, null, "Ana", "").subject()).isEqualTo("It asked you a question. Good.");
        assertThat(render("en", 3, "stuck", "Ana", "").subject()).isEqualTo("Stuck? Reply with your IFC export problem.");
        assertThat(render("de", 3, "stuck", "Ana", "").subject()).startsWith("Hängen Sie fest?");
        assertThat(render("hr", 3, "stuck", "Ana", "").body()).contains("troškovnik");
        // The variant is day 3's only.
        assertThat(render("en", 5, "stuck", "Ana", "").subject()).isEqualTo("Measure the way your office measures");
    }

    @Test
    void greetsByFirstNameOrNotAtAllAndSignsAsTheTeamWithoutASender() {
        assertThat(render("de", 0, null, "  Jana   Müller ", "").body()).startsWith("Hallo Jana,\n\n").contains("\n\nIhr boqlet-Team\n\n-- \n");
        assertThat(render("sr", 0, null, "", "").body()).startsWith("Zdravo,\n\n").contains("\n\nTim boqlet-a\n\n-- \n");
        assertThat(render("hr", 0, null, "ana@example.test", null).body()).startsWith("Pozdrav,\n\n");
        assertThat(render("bs", 12, null, "Ana", "").subject()).isEqualTo("Pošaljite ga naručitelju, bez računa");
        assertThat(OnboardingMail.firstName(null)).isNull();
    }
}
