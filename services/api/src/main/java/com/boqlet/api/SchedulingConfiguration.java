package com.boqlet.api;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/**
 * The scheduler of the `@Scheduled` tasks and the modules' tasks (`ModuleTasks`). With virtual threads on, Spring Boot's
 * own scheduler runs every fixed-delay task on one shared thread, and all of ours are fixed-delay: a slow run of one
 * (retention, maintenance, an org export, a module's task) held up the rest, the email outbox included, for as long as
 * it took (the nightly pricing suite's missing vendor invitation, 2026-12-05). A small pool lets them run side by side;
 * each task still never overlaps itself (fixed delay), and their shared state is already safe for that (concurrent maps,
 * atomics, advisory locks in the database).
 */
@Configuration(proxyBeanMethods = false)
class SchedulingConfiguration {
    static final int POOL_SIZE = 4;

    @Bean
    ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(POOL_SIZE);
        scheduler.setThreadNamePrefix("scheduling-");
        return scheduler;
    }
}
