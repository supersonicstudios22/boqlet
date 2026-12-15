package com.boqlet.api.mail;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The words of the emails, per language, out of the code: `mail/{family}_{language}.properties` on the class path
 * (UTF-8; the core's family is `messages`, a module brings its own, e.g. `pricing`). A text names its values
 * `{like_this}`; they are put in once, from the text alone, so a value that itself holds braces (an org's name, a
 * person's message) is never read as a placeholder. No `MessageFormat`: an apostrophe is just an apostrophe.
 * Every language has every key of English with the same placeholders (`MailTextsTest`); a key a language lacks
 * anyway falls back to English.
 */
public final class MailTexts {
    /** The languages emails are written in; English is the fallback. */
    public static final List<String> LANGUAGES = List.of("en", "sr", "de", "hr");
    static final Pattern PLACEHOLDER = Pattern.compile("\\{([A-Za-z][A-Za-z0-9_]*)}");
    private static final Map<String, Properties> LOADED = new ConcurrentHashMap<>();

    private final String family;
    private final String language;

    private MailTexts(String family, String language) {
        this.family = family;
        this.language = language;
    }

    /** The core's emails in the language of `locale` (a user's UI locale, or blank). */
    public static MailTexts of(String locale) { return of("messages", locale); }

    public static MailTexts of(String family, String locale) { return new MailTexts(family, language(locale)); }

    /**
     * The email language for a recipient's locale: its language when emails are written in it (`de-AT` → `de`,
     * `sr-Latn-RS` → `sr`, `hr` → `hr`); Bosnian (`bs`) and Montenegrin (`cnr`) read the Croatian texts, which are
     * ijekavian as they are; anything else, or nothing, English.
     */
    public static String language(String locale) {
        if (locale == null || locale.isBlank()) return "en";
        String language;
        try {
            language = Locale.forLanguageTag(locale.strip().replace('_', '-')).getLanguage();
        } catch (RuntimeException unreadable) {
            return "en";
        }
        if (Set.of("bs", "cnr").contains(language)) return "hr";
        return LANGUAGES.contains(language) ? language : "en";
    }

    public String language() { return language; }

    /** The text of `key` with its placeholders filled from name-value pairs: `text("x", "org", name, "link", url)`. */
    public String text(String key, Object... pairs) {
        if (pairs.length % 2 != 0) throw new IllegalArgumentException("Placeholder values come in name-value pairs.");
        String template = template(key);
        if (pairs.length == 0) return template;
        var values = new java.util.HashMap<String, String>();
        for (int i = 0; i < pairs.length; i += 2) values.put(String.valueOf(pairs[i]), String.valueOf(pairs[i + 1]));
        Matcher matcher = PLACEHOLDER.matcher(template);
        var result = new StringBuilder();
        while (matcher.find()) {
            String value = values.get(matcher.group(1));
            matcher.appendReplacement(result, Matcher.quoteReplacement(value == null ? matcher.group() : value));
        }
        matcher.appendTail(result);
        return result.toString();
    }

    /** Whether the family has the key (in English, so in every language). */
    public boolean has(String key) { return bundle(family, "en").containsKey(key); }

    private String template(String key) {
        String value = bundle(family, language).getProperty(key);
        if (value == null) value = bundle(family, "en").getProperty(key);
        if (value == null) throw new IllegalArgumentException("No email text " + family + ":" + key);
        return value;
    }

    /** One language's texts of a family, read once; empty when the file isn't there. */
    static Properties bundle(String family, String language) {
        return LOADED.computeIfAbsent(family + "_" + language, name -> {
            var properties = new Properties();
            try (InputStream in = MailTexts.class.getClassLoader().getResourceAsStream("mail/" + name + ".properties")) {
                if (in != null) properties.load(new InputStreamReader(in, StandardCharsets.UTF_8));
            } catch (IOException failure) {
                throw new UncheckedIOException(failure);
            }
            return properties;
        });
    }
}
