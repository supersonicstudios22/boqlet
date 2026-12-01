package com.boqlet.api.extension;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** D-60: a module's rates for the workbook's Rate column; a module that fails never fails the core's export. */
class CoreModulesTest {
    private static CoreModule module(String key, Map<String, BigDecimal> rates, boolean fails) {
        return new CoreModule() {
            @Override
            public String key() { return key; }

            @Override
            public Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) {
                if (fails) throw new IllegalStateException("broken module");
                return rates;
            }
        };
    }

    @Test
    void withoutModulesTheRateColumnStaysEmpty() {
        assertThat(new CoreModules(List.of()).workbookRates(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID())).isEmpty();
    }

    @Test
    void theFirstModulesRateWinsAndAFailingModuleIsLeftOut() {
        var modules = new CoreModules(List.of(module("broken", Map.of(), true),
                module("first", Map.of("a", BigDecimal.ONE), false),
                module("second", Map.of("a", BigDecimal.TEN, "b", BigDecimal.TWO), false)));
        assertThat(modules.workbookRates(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID()))
                .containsExactlyInAnyOrderEntriesOf(Map.of("a", BigDecimal.ONE, "b", BigDecimal.TWO));
    }
}
