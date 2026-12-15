package com.boqlet.api.billing;

import com.boqlet.contract.model.PlanPrice;

/**
 * A plan price's period as the API shows it and as the database stores it. A pass is paid once (`once` in the API),
 * but its row keeps `month`, a period every earlier release can read: the previous release must still list the plans
 * after a rollback (scripts/ci-rollback-check.sh), and its period enum has no `once`. The plan's `kind` says which.
 */
public final class PricePeriods {
    private PricePeriods() {}

    /** The period the API shows for a stored price of a plan of this kind. */
    public static PlanPrice.PeriodEnum shown(String stored, String kind) {
        return "pass".equals(kind) ? PlanPrice.PeriodEnum.ONCE : PlanPrice.PeriodEnum.fromValue(stored);
    }

    /** The period stored for an API period (`once` is kept as `month`; the plan's kind marks it as a pass). */
    public static String stored(String shown) {
        return "once".equals(shown) ? "month" : shown;
    }
}
