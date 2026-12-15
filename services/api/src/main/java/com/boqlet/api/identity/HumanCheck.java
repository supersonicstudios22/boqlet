package com.boqlet.api.identity;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * A captcha provider for public forms (sign-up, the contact form; review D-12, P57 "upgrade later"): the answer the
 * form's widget gave (`challengeResponse`) and the request's address, checked with the provider. `BOQLET_HUMAN_CHECK`
 * chooses it: `off` (the default: every request passes, so the signed form token, the hidden field and throttling are
 * the protection), `turnstile` (Cloudflare Turnstile) or `friendly-captcha` (Friendly Captcha v2), with the provider's
 * secret in `BOQLET_HUMAN_CHECK_SECRET` and, for Friendly Captcha, the site key in `BOQLET_HUMAN_CHECK_SITE_KEY` and
 * `BOQLET_HUMAN_CHECK_ENDPOINT` = `eu` for its EU endpoint (or a full verification URL). `HumanVerification` decides
 * what each verdict means for a request (security.md "Human check").
 */
public interface HumanCheck {
    /** PASSED: the provider vouched for the answer; FAILED: it refused it (or there was none); UNAVAILABLE: no answer from the provider. */
    enum Verdict { PASSED, FAILED, UNAVAILABLE }

    /** `off`, `turnstile` or `friendly-captcha`. */
    String provider();

    Verdict verify(String response, String remoteAddress);

    default boolean enabled() {
        return !"off".equals(provider());
    }

    /** The check that lets everyone through (`BOQLET_HUMAN_CHECK=off`). */
    HumanCheck OFF = new HumanCheck() {
        @Override public String provider() { return "off"; }
        @Override public Verdict verify(String response, String remoteAddress) { return Verdict.PASSED; }
    };

    @Configuration
    class Default {
        /**
         * The provider the environment names. A provider without its secret, or a name this server doesn't know, stops
         * the server from starting: a human check the operator asked for is never silently off.
         */
        @Bean
        @ConditionalOnMissingBean(HumanCheck.class)
        HumanCheck humanCheck(@Value("${BOQLET_HUMAN_CHECK:off}") String provider, @Value("${BOQLET_HUMAN_CHECK_SECRET:}") String secret,
                              @Value("${BOQLET_HUMAN_CHECK_SITE_KEY:}") String siteKey, @Value("${BOQLET_HUMAN_CHECK_ENDPOINT:}") String endpoint) {
            return RemoteHumanCheck.of(provider, secret, siteKey, endpoint);
        }
    }
}
