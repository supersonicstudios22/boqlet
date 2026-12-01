package com.boqlet.pricing;

import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationInitializer;
import org.springframework.stereotype.Component;

/**
 * The module's own migrations (modules.md "Database"): schema `pricing`, location `db/migration-pricing`, history
 * table `pricing.pricing_schema_history`. The core's Flyway never sees them, so the module can be left out and its
 * schema dropped. They run after the core's (the module's keys point to core tables).
 */
@Component
class PricingSchema {
    static final String LOCATION = "classpath:db/migration-pricing";

    PricingSchema(DataSource data, ObjectProvider<FlywayMigrationInitializer> core) {
        core.getIfAvailable();
        Flyway.configure()
                .dataSource(data)
                .schemas("pricing")
                .defaultSchema("pricing")
                .createSchemas(true)
                .table("pricing_schema_history")
                .locations(LOCATION)
                // An older image on a schema a newer one migrated starts, as the core's does (application.yml).
                .ignoreMigrationPatterns("*:future")
                .load()
                .migrate();
    }
}
