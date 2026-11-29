package com.boqlet.api.model;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/** Review C-40: the plan's "50 MB" is decimal, and a refusal states the size rounded up to one decimal. */
class ModelSizeTest {
    @Test
    void sizesAreDecimalMegabytesRoundedUpToOneDecimal() {
        assertThat(Models.megabytes(65_078_748)).isEqualByComparingTo("65.1");     // S10: was 62.06393051147461 (MiB)
        assertThat(Models.megabytes(50_000_000)).isEqualByComparingTo("50.0");     // exactly the Free limit: allowed
        assertThat(Models.megabytes(50_000_001)).isEqualByComparingTo("50.1");     // just over it: never "50 of 50"
        assertThat(Models.megabytes(74)).isEqualByComparingTo("0.1");
        assertThat(Models.megabytes(50_000_001).compareTo(BigDecimal.valueOf(50))).isPositive();
        assertThat(Models.megabytes(65_078_748).scale()).isEqualTo(1);
    }
}
