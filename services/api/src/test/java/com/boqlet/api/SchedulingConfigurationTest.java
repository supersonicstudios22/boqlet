package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/** A slow scheduled task doesn't hold up the others: the email outbox keeps sending while maintenance runs. */
class SchedulingConfigurationTest {
    @Test
    @SuppressWarnings("FutureReturnValueIgnored")
    void aBlockedFixedDelayTaskDoesNotStopAnother() throws InterruptedException {
        var scheduler = new SchedulingConfiguration().taskScheduler();
        scheduler.initialize();
        try {
            var release = new CountDownLatch(1);
            var started = new CountDownLatch(1);
            var ran = new CountDownLatch(3);
            scheduler.scheduleWithFixedDelay(() -> {
                started.countDown();
                try {
                    release.await();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, Duration.ofMillis(10));
            assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
            scheduler.scheduleWithFixedDelay(ran::countDown, Duration.ofMillis(10));
            assertThat(ran.await(5, TimeUnit.SECONDS)).as("the second task runs while the first is blocked").isTrue();
            release.countDown();
        } finally {
            scheduler.shutdown();
        }
    }
}
