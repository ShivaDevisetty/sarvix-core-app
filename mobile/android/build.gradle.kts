allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
subprojects {
    project.evaluationDependsOn(":app")
}
// Some plugins (home_widget) ship Kotlin that inlines JVM 11 bytecode but leave
// their own target at 1.8, and others (device_calendar) pin Java to 1.8 in their
// own build files. Kotlin is built for JVM 17 everywhere; gradle.properties
// turns the Java/Kotlin target check into a warning for those plugins.
subprojects {
    // home_widget asks for glance-appwidget "1.+", which now resolves to an
    // alpha that needs compileSdk 37; keep the stable release.
    configurations.configureEach {
        resolutionStrategy.force("androidx.glance:glance-appwidget:1.1.1")
    }
    tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile>().configureEach {
        compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
