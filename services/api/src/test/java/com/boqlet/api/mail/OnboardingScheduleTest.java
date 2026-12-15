package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.mail.Onboarding.Decision;
import com.boqlet.api.mail.Onboarding.Facts;
import org.junit.jupiter.api.Test;

/** Which getting-started email is due (F13): the day's step, at most one a day, no late ones, the variants, the stops. */
class OnboardingScheduleTest {
    private static Facts at(long hours, Integer last, Long sinceLast) {
        return new Facts(hours, last, sinceLast, true, false, false, true, true);
    }

    @Test
    void sendsTheStepWhoseDayHasCome() {
        assertThat(Onboarding.decide(at(0, null, null))).isEqualTo(new Decision.Send(0, null));
        assertThat(Onboarding.decide(at(10, 0, 10L))).isEqualTo(new Decision.Wait());
        assertThat(Onboarding.decide(at(24, 0, 24L))).isEqualTo(new Decision.Send(1, null));
        assertThat(Onboarding.decide(at(50, 1, 26L))).isEqualTo(new Decision.Wait());     // day 2: nothing new
        assertThat(Onboarding.decide(at(72, 1, 48L))).isEqualTo(new Decision.Send(3, null));
        assertThat(Onboarding.decide(at(5 * 24 + 3, 3, 51L))).isEqualTo(new Decision.Send(5, null));
        assertThat(Onboarding.decide(at(8 * 24, 5, 72L))).isEqualTo(new Decision.Send(8, null));
        assertThat(Onboarding.decide(at(12 * 24, 8, 96L))).isEqualTo(new Decision.Send(12, null));
        assertThat(Onboarding.decide(at(16 * 24, 12, 96L))).isEqualTo(new Decision.Send(16, null));
        // After the last one the series is over.
        assertThat(Onboarding.decide(at(16 * 24 + 5, 16, 5L))).isEqualTo(new Decision.Stop());
    }

    @Test
    void neverTwoInADayAndNoLateSteps() {
        // Day 0's email went out late (hour 23): day 1's waits until 20 hours have passed, still on day 1.
        assertThat(Onboarding.decide(at(25, 0, 2L))).isEqualTo(new Decision.Wait());
        assertThat(Onboarding.decide(at(43, 0, 20L))).isEqualTo(new Decision.Send(1, null));
        // The job was down over day 3 and 4: day 3's email is not sent on day 5; day 5's is.
        assertThat(Onboarding.decide(at(4 * 24 + 1, 1, 73L))).isEqualTo(new Decision.Send(3, null));
        assertThat(Onboarding.decide(at(5 * 24 + 1, 1, 97L))).isEqualTo(new Decision.Send(5, null));
        // More than a day past a step's day: waits for the next step.
        assertThat(Onboarding.decide(at(10 * 24, 5, 100L))).isEqualTo(new Decision.Wait());
        // Far past the end without the last step: over.
        assertThat(Onboarding.decide(at(20 * 24, 12, 200L))).isEqualTo(new Decision.Stop());
    }

    @Test
    void dayThreeAsksAnOrgWithoutABoqWhetherItIsStuck() {
        var stuck = new Facts(72, 1, 48L, true, false, false, false, true);
        assertThat(Onboarding.decide(stuck)).isEqualTo(new Decision.Send(3, "stuck"));
        // Other days have no variant.
        assertThat(Onboarding.decide(new Facts(5 * 24, 3, 48L, true, false, false, false, true))).isEqualTo(new Decision.Send(5, null));
    }

    @Test
    void theSetupCallIsOnlyOfferedDuringTheTrial() {
        assertThat(Onboarding.decide(new Facts(16 * 24, 12, 96L, true, false, false, true, false))).isEqualTo(new Decision.Stop());
        assertThat(Onboarding.decide(new Facts(16 * 24, 12, 96L, true, false, false, true, true))).isEqualTo(new Decision.Send(16, null));
    }

    @Test
    void stopsForGoodWhenOptedOutSuspendedDeletedOrNoLongerTheOwner() {
        assertThat(Onboarding.decide(new Facts(24, 0, 24L, true, true, false, true, true))).isEqualTo(new Decision.Stop());
        assertThat(Onboarding.decide(new Facts(24, 0, 24L, false, false, false, true, true))).isEqualTo(new Decision.Stop());
        assertThat(Onboarding.decide(new Facts(0, null, null, true, false, true, true, true))).isEqualTo(new Decision.Stop());
    }
}
