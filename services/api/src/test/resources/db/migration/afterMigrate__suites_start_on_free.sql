-- Test-only Flyway callback (never in the image): the Java tests and the shared suites they run (NativeWorkerTest)
-- check the default plan's limits on orgs they create, so here the default plan has no trial and a new org starts
-- on Free, as before V65 seeded the 30-day Studio trial. PlanTiersTest skips this callback
-- (`spring.flyway.skip-default-callbacks`) and tests the seeded trial; plans.test.ts sets its own.
UPDATE plans SET trial_plan_id = NULL, trial_days = NULL WHERE id = 'free' AND trial_plan_id = 'studio';
