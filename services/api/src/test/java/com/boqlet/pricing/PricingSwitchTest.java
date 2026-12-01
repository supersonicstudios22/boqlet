package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.extension.CoreModule;
import java.nio.charset.StandardCharsets;
import java.util.Objects;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/**
 * P36, D-60: the platform flag. Without `boqlet.modules.pricing.enabled=true` the module adds not one bean (no
 * routes, no migrations, no entitlement key); it registers through Spring Boot's auto-configuration list, which
 * is the only place outside its package that names it.
 */
class PricingSwitchTest {
    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(PricingConfiguration.class));

    @Test
    void offByDefaultAndWhenTheFlagIsFalse() {
        runner.run(context -> {
            assertThat(context).doesNotHaveBean(PricingModule.class);
            assertThat(context.getBeansOfType(CoreModule.class)).isEmpty();
            assertThat(context).doesNotHaveBean(PricingSchema.class);
        });
        runner.withPropertyValues("boqlet.modules.pricing.enabled=false")
                .run(context -> assertThat(context).doesNotHaveBean(PricingController.class));
    }

    @Test
    void theAutoConfigurationListNamesTheModule() throws Exception {
        try (var list = Objects.requireNonNull(getClass().getResourceAsStream(
                "/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports"))) {
            assertThat(new String(list.readAllBytes(), StandardCharsets.UTF_8)).contains(PricingConfiguration.class.getName());
        }
    }
}
