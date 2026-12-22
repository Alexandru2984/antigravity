plugins {
    kotlin("jvm") version "2.4.21"
    kotlin("plugin.serialization") version "2.4.21"
    id("io.ktor.plugin") version "3.6.3"
}

group = "com.polymarket"
version = "0.2.0"

application {
    mainClass.set("com.polymarket.profile.ApplicationKt")
}

kotlin {
    jvmToolchain(21)
    compilerOptions { allWarningsAsErrors.set(true) }
}

ktor {
    fatJar { archiveFileName.set("profile-service-fat.jar") }
}

tasks.named("buildFatJar") {
    dependsOn(tasks.named("test"))
}

tasks.named("shadowJar") {
    dependsOn(tasks.named("test"))
}

tasks.test {
    useJUnitPlatform()
    testLogging { events("passed", "skipped", "failed") }
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("io.ktor:ktor-server-netty")
    implementation("io.ktor:ktor-server-content-negotiation")
    implementation("io.ktor:ktor-serialization-kotlinx-json")
    implementation("io.ktor:ktor-server-auth-jwt")
    implementation("io.ktor:ktor-server-status-pages")

    implementation("org.jetbrains.exposed:exposed-jdbc:1.6.2")
    implementation("org.jetbrains.exposed:exposed-java-time:1.6.2")
    implementation("org.postgresql:postgresql:42.7.15")
    implementation("com.zaxxer:HikariCP:7.1.0")
    implementation("org.apache.kafka:kafka-clients:4.4.0")
    implementation("ch.qos.logback:logback-classic:1.6.10")

    constraints {
        // CVE-2026-106451 in the version the Kafka client asks for.
        implementation("at.yawk.lz4:lz4-java:1.15.0")
    }

    testImplementation("io.ktor:ktor-server-test-host")
    testImplementation(kotlin("test"))
}
