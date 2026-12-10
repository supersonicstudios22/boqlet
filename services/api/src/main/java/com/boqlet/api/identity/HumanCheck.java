package com.boqlet.api.identity;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * A captcha or proof-of-work provider for public sign-up (review D-12; P57 "upgrade later"): the
 * answer the form sent (`challengeResponse`) and the request's address. The default passes every
 * request, so the signed form token, the hidden field and throttling are the protection until a
 * provider is plugged in as a bean of this type.
 */
public interface HumanCheck {
    boolean passes(String response, String remoteAddress);

    @Configuration
    class Default {
        @Bean
        @ConditionalOnMissingBean(HumanCheck.class)
        HumanCheck noHumanCheck() {
            return (response, remoteAddress) -> true;
        }
    }
}
