package com.polymarket.profile

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.apache.kafka.clients.consumer.ConsumerConfig
import org.apache.kafka.clients.consumer.KafkaConsumer
import org.apache.kafka.common.serialization.StringDeserializer
import org.slf4j.LoggerFactory
import java.time.Duration
import java.time.OffsetDateTime
import java.util.UUID
import kotlin.concurrent.thread

private const val REGISTERED = "polymarket.users.registered"
private const val DELETED = "polymarket.users.deleted"

/** Creates a profile for every new account and erases it with the account. */
class AccountEvents(private val brokers: String, private val profiles: ProfileRepository) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun start() = thread(name = "account-events", isDaemon = true) {
        while (true) {
            try {
                consume()
            } catch (e: Exception) {
                // Nothing was committed, so the events are read again.
                log.error("Account events interrupted, retrying", e)
                Thread.sleep(5_000)
            }
        }
    }

    private fun consume(): Nothing = KafkaConsumer(
        mapOf(
            ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG to brokers,
            ConsumerConfig.GROUP_ID_CONFIG to "profile-service",
            ConsumerConfig.AUTO_OFFSET_RESET_CONFIG to "earliest",
            ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG to false,
        ),
        StringDeserializer(),
        StringDeserializer(),
    ).use { consumer ->
        consumer.subscribe(listOf(REGISTERED, DELETED))
        while (true) {
            val records = consumer.poll(Duration.ofSeconds(1))
            records.forEach { handle(it.topic(), it.value()) }
            if (!records.isEmpty) consumer.commitSync()
        }
        @Suppress("UNREACHABLE_CODE")
        error("unreachable")
    }

    fun handle(topic: String, value: String) {
        val event = parse(value) ?: return log.warn("Skipped a malformed event from {}", topic)
        when (topic) {
            REGISTERED -> profiles.create(event.first, event.second)
            DELETED -> profiles.delete(event.first)
        }
    }

    private fun parse(value: String): Pair<UUID, OffsetDateTime>? = runCatching {
        val event = Json.parseToJsonElement(value).jsonObject
        val userId = event.getValue("user_id").jsonPrimitive.content.toUuidOrNull()!!
        userId to OffsetDateTime.parse(event.getValue("ts").jsonPrimitive.content)
    }.getOrNull()
}
