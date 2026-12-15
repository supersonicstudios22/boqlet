package com.boqlet.api.mail;

/**
 * The words of one getting-started email (`Onboarding`): a greeting by first name, a few short paragraphs, one link
 * into the app, the sender's signature, and the opt-out line with its one-click link. Plain text; the texts are the
 * `onboarding.*` keys of `mail/messages_*.properties`.
 */
final class OnboardingMail {
    private OnboardingMail() {}

    /**
     * @param app the app's absolute URL, without a trailing slash
     * @param slug the org's address, for the links into it
     * @param signature the sender's name, or blank for "the boqlet team" in the recipient's language
     * @param unsubscribe the absolute one-click link
     */
    static EmailDelivery.Text render(MailTexts t, int step, String variant, String name, String org, String app, String slug,
                                     String signature, String unsubscribe) {
        String key = "onboarding.d" + step + ("stuck".equals(variant) && step == 3 ? ".stuck" : "");
        if (!t.has(key + ".subject")) throw new IllegalArgumentException("No onboarding email for step " + step);
        String projects = app + "/" + slug + "/projects";
        String link = switch (step) {
            case 1 -> projects + "/new";
            case 5 -> app + "/" + slug + "/library";
            default -> projects;
        };
        String first = firstName(name);
        String body = (first == null ? t.text("onboarding.greeting.anonymous") : t.text("onboarding.greeting", "firstName", first))
                + "\n\n" + t.text(key + ".body", "revit", app + t.text("onboarding.blog.revit"),
                        "archicad", app + t.text("onboarding.blog.archicad"))
                + "\n\n" + t.text(key + ".cta", "link", link)
                + "\n\n" + (signature == null || signature.isBlank() ? t.text("onboarding.signature.team") : signature.strip())
                + "\n\n-- \n" + t.text("onboarding.optout", "org", org, "link", unsubscribe);
        return new EmailDelivery.Text(t.text(key + ".subject"), body);
    }

    /** The first word of a person's name, or null when there is none worth greeting (blank, or an address). */
    static String firstName(String name) {
        if (name == null || name.isBlank() || name.contains("@")) return null;
        return name.strip().split("\\s+", 2)[0];
    }
}
