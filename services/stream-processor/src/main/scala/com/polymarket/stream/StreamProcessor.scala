package com.polymarket.stream

import com.sun.net.httpserver.HttpServer
import org.apache.kafka.clients.consumer.ConsumerConfig
import org.apache.kafka.common.serialization.StringDeserializer
import org.apache.pekko.actor.typed.ActorSystem
import org.apache.pekko.actor.typed.scaladsl.Behaviors
import org.apache.pekko.kafka.ConsumerMessage.CommittableOffsetBatch
import org.apache.pekko.kafka.scaladsl.{Committer, Consumer}
import org.apache.pekko.kafka.{
  CommitterSettings,
  ConsumerSettings,
  Subscriptions
}
import org.apache.pekko.stream.RestartSettings
import org.apache.pekko.stream.scaladsl.{RestartSource, Sink}

import java.net.InetSocketAddress
import scala.concurrent.duration._

/** Copies business events from Kafka to ClickHouse in batches. Offsets are
  * committed after the insert, so an outage delays events without losing any; a
  * crash between the two can count a batch twice, which statistics tolerate.
  */
object StreamProcessor extends App {
  implicit val system: ActorSystem[Nothing] =
    ActorSystem(Behaviors.empty, "stream-processor")
  import system.executionContext

  private def required(name: String): String =
    sys.env.getOrElse(
      name,
      throw new IllegalStateException(s"$name is required")
    )

  private val clickHouse = new ClickHouse(
    required("CLICKHOUSE_URL"),
    required("CLICKHOUSE_USER"),
    required("CLICKHOUSE_PASSWORD")
  )

  private val consumerSettings =
    ConsumerSettings(system, new StringDeserializer, new StringDeserializer)
      .withBootstrapServers(required("KAFKA_BROKERS"))
      .withGroupId("stream-processor")
      .withProperty(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")

  RestartSource
    .onFailuresWithBackoff(RestartSettings(1.second, 30.seconds, 0.2)) { () =>
      Consumer
        .committableSource(
          consumerSettings,
          Subscriptions.topics(Events.Topics)
        )
        .groupedWithin(1000, 2.seconds)
        .mapAsync(1) { batch =>
          val rows = batch.flatMap { message =>
            val record = message.record
            val row =
              Events.toRow(record.topic, record.value, record.timestamp)
            if (row.isEmpty)
              system.log.warn(
                "Skipped a malformed event from {} at offset {}",
                record.topic,
                record.offset
              )
            row
          }
          clickHouse.insert(rows).map { _ =>
            system.log.info("Stored {} events", rows.size)
            CommittableOffsetBatch(batch.map(_.committableOffset))
          }
        }
        .via(Committer.flow(CommitterSettings(system)))
    }
    .runWith(Sink.ignore)

  private val port = sys.env.getOrElse("PORT", "4013").toInt
  private val health = HttpServer.create(new InetSocketAddress(port), 0)
  health.createContext(
    "/health",
    exchange => {
      val body = """{"status":"ok","service":"stream-processor"}""".getBytes
      exchange.getResponseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, body.length.toLong)
      exchange.getResponseBody.write(body)
      exchange.close()
    }
  )
  health.start()
}
