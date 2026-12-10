package com.boqlet.api;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

/**
 * P36: dependencies point one way. The core (`com.boqlet.api`) never depends on a module (`com.boqlet.pricing`,
 * `com.boqlet.modules`), so with the module deleted the core builds; its tests neither (CoreTestsArchitectureTest).
 */
@AnalyzeClasses(packages = "com.boqlet.api", importOptions = ImportOption.DoNotIncludeTests.class)
class CoreArchitectureTest {
    static final String[] MODULES = {"com.boqlet.modules..", "com.boqlet.pricing..", "com.boqlet.api.pricing.."};

    @ArchTest
    static final ArchRule coreDoesNotDependOnModules = noClasses().that().resideInAPackage("com.boqlet.api..")
            .should().dependOnClassesThat().resideInAnyPackage(MODULES);
}
