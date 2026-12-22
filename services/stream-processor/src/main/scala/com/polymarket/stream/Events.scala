package com.polymarket.stream

import play.api.libs.json.{JsObject, JsValue, Json}

import java.time.Instant
import scala.util.Try

/** Turns Kafka messages into rows of the ClickHouse table `events`. */
object Events {
  private val Prefix = "polymarket."

  val Topics: Set[String] = Set(
    "users.registered",
    "listings.created",
    "listings.sold",
    "payments.completed",
    "reviews.created"
  ).map(Prefix + _)

  /** One JSONEachRow line, or None if the message is not a JSON object. Only
    * what the figures need is kept: no texts and no personal data beyond ids.
    */
  def toRow(topic: String, value: String, timestamp: Long): Option[String] =
    Try(Json.parse(value)).toOption.collect { case event: JsObject =>
      def text(names: String*): JsValue =
        Json.toJson(names.flatMap(n => (event \ n).asOpt[String]).headOption)

      Json.stringify(
        Json.obj(
          "event_type" -> topic.stripPrefix(Prefix).replace('.', '_'),
          "user_id" -> text("user_id", "buyer_id", "reviewer_id", "seller_id"),
          "listing_id" -> text("listing_id", "id"),
          "category" -> text("category"),
          "amount_cents" -> Seq("amount", "price")
            .flatMap(n => (event \ n).asOpt[Long])
            .headOption,
          "currency" -> (event \ "currency")
            .asOpt[String]
            .getOrElse[String](""),
          "created_at" -> Instant.ofEpochMilli(timestamp).toString
        )
      )
    }
}
