package com.boqlet.api.billing;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The one seam between boqlet and a payment provider (review D-15, F14 "Billing adapter"). Every
 * subscription feature (trials, passes, downgrades, plan requests) is core code; a provider only
 * hosts checkout and the customer portal and reports subscription changes by webhook. The provider
 * in use is chosen by `BOQLET_BILLING_PROVIDER` ({@link PaymentProviders}); only the
 * {@link StubPaymentProvider} exists (a real provider is out of scope, DEC-04).
 */
public interface PaymentProvider {
    /** The id in `/webhooks/billing/{provider}` and `subscriptions.provider`. */
    String id();

    /** A hosted checkout page for the plan, or empty when the provider has none (the choice is then recorded as a request). */
    Optional<String> checkoutUrl(CheckoutIntent intent);

    /** The provider's customer portal, or empty when it has none. */
    Optional<String> portalUrl(UUID org, String returnUrl);

    /** Whether {@link #portalUrl} can answer, for the billing page (`Subscription.portal`). */
    boolean hasPortal();

    /** Whether {@link #checkoutUrl} gives a page; without, the billing page asks for the plan (`Subscription.checkout`, review D-19). */
    boolean hasCheckout();

    /** Verifies the signature over the raw body and maps it to an event; throws {@link InvalidWebhook} otherwise. */
    BillingEvent parseWebhook(Map<String, String> headers, byte[] body) throws InvalidWebhook;

    /** Ends the provider's subscription for the org (the platform admin moved it to manual billing). */
    void cancel(UUID org);

    record CheckoutIntent(UUID org, String planId, UUID user, String returnUrl) {}

    /**
     * A subscription change. `type`: `subscription.activated`, `subscription.changed` (plan and period),
     * `subscription.past_due`, `subscription.cancelled` (the org goes back to the default plan).
     */
    record BillingEvent(String id, String type, UUID org, String planId, OffsetDateTime currentPeriodEnd) {}

    /** A webhook that is not the provider's or not understood; `code` is the API's error code. */
    final class InvalidWebhook extends Exception {
        private final String code;

        public InvalidWebhook(String code, String message) {
            super(message);
            this.code = code;
        }

        public String code() { return code; }
    }
}
