package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import org.junit.jupiter.api.Test;

/** The email texts per language (`mail/{family}_{language}.properties`): complete, consistent, and the language mapping. */
class MailTextsTest {
    /** Every family on the class path (the core's `messages`, a module's own), found from its English file. */
    private static Set<String> families() throws Exception {
        var directory = Path.of(MailTextsTest.class.getClassLoader().getResource("mail").toURI());
        var families = new TreeSet<String>();
        try (var files = Files.list(directory)) {
            files.map(file -> file.getFileName().toString()).filter(name -> name.endsWith("_en.properties"))
                    .forEach(name -> families.add(name.substring(0, name.length() - "_en.properties".length())));
        }
        return families;
    }

    private static Set<String> placeholders(String text) {
        var names = new TreeSet<String>();
        Matcher matcher = MailTexts.PLACEHOLDER.matcher(text);
        while (matcher.find()) names.add(matcher.group(1));
        return names;
    }

    @Test
    void everyLanguageHasEveryKeyWithTheSamePlaceholdersAsEnglish() throws Exception {
        assertThat(families()).contains("messages");
        var problems = new ArrayList<String>();
        for (String family : families()) {
            var english = MailTexts.bundle(family, "en");
            assertThat(english).as(family).isNotEmpty();
            for (String language : MailTexts.LANGUAGES) {
                var bundle = MailTexts.bundle(family, language);
                for (String key : english.stringPropertyNames()) {
                    String text = bundle.getProperty(key);
                    if (text == null) problems.add(family + "_" + language + ": missing " + key);
                    else if (text.isBlank()) problems.add(family + "_" + language + ": empty " + key);
                    else if (!placeholders(text).equals(placeholders(english.getProperty(key)))) {
                        problems.add(family + "_" + language + ": " + key + " has " + placeholders(text) + ", English "
                                + placeholders(english.getProperty(key)));
                    }
                }
                for (String key : bundle.stringPropertyNames()) {
                    if (!english.containsKey(key)) problems.add(family + "_" + language + ": " + key + " is not in English");
                }
                // A brace that is no placeholder is a typo ("{org" or "{ org }").
                for (String key : bundle.stringPropertyNames()) {
                    String rest = MailTexts.PLACEHOLDER.matcher(bundle.getProperty(key)).replaceAll("");
                    if (rest.contains("{") || rest.contains("}")) problems.add(family + "_" + language + ": stray brace in " + key);
                }
            }
        }
        assertThat(problems).isEmpty();
    }

    @Test
    void picksTheEmailLanguageFromTheRecipientsLocale() {
        assertThat(MailTexts.language("de-AT")).isEqualTo("de");
        assertThat(MailTexts.language("de")).isEqualTo("de");
        assertThat(MailTexts.language("hr")).isEqualTo("hr");
        assertThat(MailTexts.language("hr-HR")).isEqualTo("hr");
        assertThat(MailTexts.language("sr-Latn-RS")).isEqualTo("sr");
        assertThat(MailTexts.language("sr")).isEqualTo("sr");
        assertThat(MailTexts.language("sr_RS")).isEqualTo("sr");
        // Bosnian and Montenegrin read the ijekavian Croatian texts.
        assertThat(MailTexts.language("bs")).isEqualTo("hr");
        assertThat(MailTexts.language("bs-Latn-BA")).isEqualTo("hr");
        assertThat(MailTexts.language("cnr")).isEqualTo("hr");
        // Anything else, or nothing, is English.
        assertThat(MailTexts.language("en-XA")).isEqualTo("en");
        assertThat(MailTexts.language("fr")).isEqualTo("en");
        assertThat(MailTexts.language("")).isEqualTo("en");
        assertThat(MailTexts.language(null)).isEqualTo("en");
        assertThat(MailTexts.language("not a locale!")).isEqualTo("en");
    }

    @Test
    void fillsPlaceholdersOnceSoAValueWithBracesStaysAsItIs() {
        var t = MailTexts.of("en");
        assertThat(t.text("orgDeleted.body", "org", "Firm {org} $1 \\")).isEqualTo("Deletion was requested for Firm {org} $1 \\.");
        // A placeholder without a value is left visible rather than dropped.
        assertThat(t.text("orgDeleted.body")).isEqualTo("Deletion was requested for {org}.");
        assertThat(MailTexts.of("de-CH").text("orgDeleted.subject")).isEqualTo("Organisation wird gelöscht | boqlet");
        assertThat(MailTexts.of("hr").text("links.open", "url", "https://x")).isEqualTo("Otvori u boqletu: https://x");
    }
}
