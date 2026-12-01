package com.boqlet.api;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

/** P36: the core's tests never depend on a module either, so they all run and pass with the module deleted. */
@AnalyzeClasses(packages = "com.boqlet.api", importOptions = ImportOption.OnlyIncludeTests.class)
class CoreTestsArchitectureTest {
    @ArchTest
    static final ArchRule coreTestsDoNotDependOnModules = noClasses().that().resideInAPackage("com.boqlet.api..")
            .should().dependOnClassesThat().resideInAnyPackage(CoreArchitectureTest.MODULES);
}
