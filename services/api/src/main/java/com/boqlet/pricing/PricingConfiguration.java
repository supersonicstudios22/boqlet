package com.boqlet.pricing;

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.flyway.FlywayAutoConfiguration;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.FilterType;

/**
 * The pricing module (P36, docs/architecture/modules.md): rate list (D-60), pricebooks and the firm's estimate
 * (F20, D-61). It registers itself through Spring Boot's auto-configuration list
 * (`META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`), so no core class names
 * it; the core scans `com.boqlet.api` only. The platform flag `boqlet.modules.pricing.enabled`
 * (`BOQLET_MODULES_PRICING_ENABLED=true`) switches it on; off, not one of its beans exists, `/pricing/**` answers
 * 404 like any unknown route and the core runs alone. Per org, the plan entitlement `pricingModule` switches it on.
 *
 * Removing it: delete this package, `db/migration-pricing`, the auto-configuration list entry and
 * `openapi-pricing.yaml`; drop the schema `pricing`.
 */
@AutoConfiguration(after = FlywayAutoConfiguration.class)
@ConditionalOnProperty(prefix = "boqlet.modules.pricing", name = "enabled", havingValue = "true")
@ComponentScan(basePackageClasses = PricingConfiguration.class,
        excludeFilters = @ComponentScan.Filter(type = FilterType.ASSIGNABLE_TYPE, classes = PricingConfiguration.class))
public class PricingConfiguration {
}
