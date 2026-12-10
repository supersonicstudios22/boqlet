package com.boqlet.api.billing;

import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** The payment provider in use, chosen by `BOQLET_BILLING_PROVIDER` (default `stub`, review D-15). */
@Component
public class PaymentProviders {
    private final PaymentProvider current;

    PaymentProviders(List<PaymentProvider> all, @Value("${BOQLET_BILLING_PROVIDER:stub}") String chosen) {
        this.current = all.stream().filter(provider -> provider.id().equals(chosen)).findFirst()
                .orElseThrow(() -> new IllegalStateException("BOQLET_BILLING_PROVIDER names no payment provider: " + chosen));
    }

    public PaymentProvider current() { return current; }

    /** A provider by its webhook id: only the one in use accepts webhooks. */
    Optional<PaymentProvider> forWebhook(String id) {
        return current.id().equals(id) ? Optional.of(current) : Optional.empty();
    }
}
