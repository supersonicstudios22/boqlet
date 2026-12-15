package com.boqlet.api.billing;

import io.micrometer.core.instrument.MeterRegistry;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Reconciliation with the payment provider (plans-and-limits.md "Paddle payments"): a webhook the provider never
 * delivered (or gave up on) would leave an org on the wrong plan for good, so every `BOQLET_PADDLE_SYNC_POLL_MS` (6 h)
 * the provider is asked for each org's subscription ({@link PaymentProvider#syncSubscription}) and the answer goes
 * through the webhook's own path ({@link BillingWebhooks#sync}), applied only when the provider changed the subscription
 * after the last event applied. Only a provider that can be asked takes part (Paddle, not the stub).
 *
 * <p>Once across instances (an advisory lock held for the run); orgs one after another with a pause between them, well
 * inside Paddle's rate limit; each org in its own transaction, so one org's failure (the provider refusing, an answer not
 * understood) is logged and counted and the next org goes on. Outcomes count in `boqlet.billing.sync` by `outcome`:
 * `applied`, `unchanged`, `none` (nothing at the provider), `refused` (org or plan gone), `failed`.
 */
@Service
class BillingSync {
    static final String METER = "boqlet.billing.sync";
    private static final Logger LOG = LoggerFactory.getLogger(BillingSync.class);
    private static final Duration PAUSE = Duration.ofMillis(500);
    /** An account without a running subscription (ended, or a checkout never finished) is asked about this long after it last changed. */
    private static final int RECENT_DAYS = 30;
    /**
     * The org's accounts with the provider worth asking about: a subscription not ended (`canceled` is the provider's word
     * for the end it can't come back from), or anything that changed lately. An org being deleted is left alone.
     */
    private static final String CANDIDATES = """
            SELECT b.org_id FROM billing_accounts b JOIN orgs o ON o.id = b.org_id AND o.status <> 'deleting'
            WHERE b.provider = ? AND (b.subscription_id IS NOT NULL OR b.customer_id IS NOT NULL)
              AND ((b.subscription_id IS NOT NULL AND b.status IS DISTINCT FROM 'canceled') OR b.updated_at > now() - ? * interval '1 day')
            ORDER BY b.org_id
            """;

    private final JdbcTemplate database;
    private final TransactionTemplate leader;
    private final TransactionTemplate each;
    private final Supplier<PaymentProvider> provider;
    private final BillingWebhooks webhooks;
    private final MeterRegistry meters;
    private final Duration pause;

    @Autowired
    BillingSync(JdbcTemplate database, PlatformTransactionManager transactions, PaymentProviders providers, BillingWebhooks webhooks,
                MeterRegistry meters) {
        this(database, transactions, providers::current, webhooks, meters, PAUSE);
    }

    BillingSync(JdbcTemplate database, PlatformTransactionManager transactions, Supplier<PaymentProvider> provider, BillingWebhooks webhooks,
                MeterRegistry meters, Duration pause) {
        this.database = database;
        this.leader = new TransactionTemplate(transactions);
        this.each = new TransactionTemplate(transactions);
        this.each.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.provider = provider;
        this.webhooks = webhooks;
        this.meters = meters;
        this.pause = pause;
    }

    @Scheduled(fixedDelayString = "${BOQLET_PADDLE_SYNC_POLL_MS:21600000}", initialDelay = 600000)
    void poll() {
        try {
            run();
        } catch (RuntimeException failure) {
            LOG.warn("Billing reconciliation failed ({})", failure.getClass().getSimpleName(), failure);
        }
    }

    /** One run: the outcomes by name, empty when the provider can't be asked or another instance is running it. */
    Map<String, Integer> run() {
        var current = provider.get();
        var counts = new LinkedHashMap<String, Integer>();
        if (!current.syncs()) return counts;
        leader.executeWithoutResult(status -> {
            if (!Boolean.TRUE.equals(database.queryForObject("SELECT pg_try_advisory_xact_lock(hashtextextended('billing-sync', 0))",
                    Boolean.class))) return;
            var orgs = database.queryForList(CANDIDATES, UUID.class, current.id(), RECENT_DAYS);
            for (int index = 0; index < orgs.size(); index++) {
                if (index > 0 && !rest()) break;
                String outcome = once(current, orgs.get(index));
                counts.merge(outcome, 1, Integer::sum);
                meters.counter(METER, "outcome", outcome).increment();
            }
        });
        if (!counts.isEmpty()) LOG.info("Billing reconciliation with {}: {}", current.id(), counts);
        return counts;
    }

    /** One org: the provider asked and the answer applied in a transaction of its own. */
    private String once(PaymentProvider current, UUID org) {
        try {
            return each.execute(status -> {
                var event = current.syncSubscription(org);
                if (event.isEmpty()) return "none";
                return switch (webhooks.sync(current.id(), event.get())) {
                    case APPLIED -> "applied";
                    case UNCHANGED -> "unchanged";
                    case REFUSED -> "refused";
                };
            });
        } catch (RuntimeException failure) {
            // The provider's adapter logs its own refusals (without the key); this names the org and what failed.
            LOG.warn("Billing reconciliation of org {} failed ({}: {})", org, failure.getClass().getSimpleName(), failure.getMessage());
            return "failed";
        }
    }

    /** The pause between orgs; false when the thread is interrupted (the application is stopping). */
    private boolean rest() {
        if (pause.isZero()) return true;
        try {
            Thread.sleep(pause);
            return true;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        }
    }
}
