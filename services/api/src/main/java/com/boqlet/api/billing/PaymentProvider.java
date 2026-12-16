package com.boqlet.api.billing;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The one seam between boqlet and a payment provider (review D-15, F14 "Billing adapter"). Every
 * subscription feature (trials, passes, downgrades, plan requests) is core code; a provider only
 * hosts checkout and the customer portal and reports subscription changes by webhook (and, when it can, by being asked:
 * {@link #syncSubscription}, a missed webhook's repair). The provider
 * in use is chosen by `BOQLET_BILLING_PROVIDER` ({@link PaymentProviders}): the {@link StubPaymentProvider}
 * (default, manual billing) or the {@link PaddlePaymentProvider} (Paddle Billing as merchant of record).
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

    /** Whether {@link #portalUrl} can answer for this org (a provider's portal needs the org's customer there). */
    default boolean hasPortal(UUID org) { return hasPortal(); }

    /** Whether {@link #checkoutUrl} gives a page; without, the billing page asks for the plan (`Subscription.checkout`, review D-19). */
    boolean hasCheckout();

    /** Verifies the signature over the raw body and maps it to an event; throws {@link InvalidWebhook} otherwise. */
    BillingEvent parseWebhook(Map<String, String> headers, byte[] body) throws InvalidWebhook;

    /** Ends the provider's subscription for the org (the platform admin moved it to manual billing). */
    void cancel(UUID org);

    /** Whether {@link #syncSubscription} asks the provider (the reconciliation job, {@link BillingSync}); the stub can't. */
    default boolean syncs() { return false; }

    /**
     * The provider's current state of the org's subscription as the event its webhook would have brought, for the
     * reconciliation job ({@link BillingSync}): `account().eventAt()` is when the provider last changed the subscription,
     * and the id is built from the subscription and that time, so the same state is applied once. Empty when there is
     * nothing to compare (no provider API, no subscription there). Throws when the provider can't be asked or its answer
     * is not understood; the job counts that and goes on with the next org.
     */
    default Optional<BillingEvent> syncSubscription(UUID org) { return Optional.empty(); }

    /**
     * The discount names this provider can attach to an org's payments (DEC-437), e.g. `western-balkans`; a platform admin
     * gives one to an org after checking its eligibility (`subscriptions.discount`). Empty when the provider has none
     * (the stub: a manually billed org is invoiced at whatever amount the admin agrees).
     */
    default java.util.List<String> discounts() { return java.util.List.of(); }

    /**
     * The org's discount changed to `discount` (a name from {@link #discounts()}, or null: removed). A provider whose
     * subscription for the org is running sets it there from the next billing period; throws when the provider can't be
     * reached, so the change is not kept. Checkouts read the org's discount themselves.
     */
    default void discountChanged(UUID org, String discount) {}

    /** `interval`: `month` or `year`, the billing period of a subscription plan (ignored for a pass). */
    record CheckoutIntent(UUID org, String planId, UUID user, String returnUrl, String interval) {
        public CheckoutIntent(UUID org, String planId, UUID user, String returnUrl) {
            this(org, planId, user, returnUrl, "year");
        }
    }

    /**
     * A subscription change. `type`: `subscription.activated`, `subscription.changed` (plan and period),
     * `subscription.past_due`, `subscription.cancelled` (the org goes back to the default plan),
     * `pass.purchased` (the org gets the pass plan `planId` for its `passDays`, review D-16), or `ignored`: an
     * event the provider sends that boqlet does not act on (answered 200 so the provider doesn't retry, audited).
     * `account`: the provider's references the event reports (customer, subscription), or null (the stub).
     */
    record BillingEvent(String id, String type, UUID org, String planId, OffsetDateTime currentPeriodEnd, Account account) {
        public static final String IGNORED = "ignored";
        public static final String PASS_PURCHASED = "pass.purchased";

        public BillingEvent(String id, String type, UUID org, String planId, OffsetDateTime currentPeriodEnd) {
            this(id, type, org, planId, currentPeriodEnd, null);
        }

        /** An event the provider sent that boqlet does not act on; `planId` carries the provider's event type. */
        public static BillingEvent ignored(String id, String providerType) {
            return new BillingEvent(id, IGNORED, null, providerType, null, null);
        }

        public boolean isIgnored() { return IGNORED.equals(type); }
    }

    /**
     * The provider's references for an org (`billing_accounts`): its customer, its subscription, that subscription's
     * status as the provider names it, its billing period, and when the provider says the event happened.
     */
    record Account(String customerId, String subscriptionId, String status, String interval, OffsetDateTime eventAt) {}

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
