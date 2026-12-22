package com.polymarket.stream

import org.scalatest.funsuite.AnyFunSuite
import play.api.libs.json.{JsNull, JsNumber, JsString, Json}

class EventsSpec extends AnyFunSuite {
  private def row(topic: String, value: String) =
    Events.toRow(s"polymarket.$topic", value, 1797937051123L).map(Json.parse)

  test("a listing keeps its category and price, but none of its texts") {
    val value =
      """{"id":"l1","seller_id":"s1","title":"Secret","category":"auto","price":1250,"currency":"EUR"}"""
    val stored = row("listings.created", value).get
    assert((stored \ "event_type").get == JsString("listings_created"))
    assert((stored \ "user_id").get == JsString("s1"))
    assert((stored \ "listing_id").get == JsString("l1"))
    assert((stored \ "category").get == JsString("auto"))
    assert((stored \ "amount_cents").get == JsNumber(1250))
    assert((stored \ "currency").get == JsString("EUR"))
    assert(
      (stored \ "created_at").get == JsString("2026-12-22T10:57:31.123Z")
    )
    assert(!stored.toString.contains("Secret"))
  }

  test("a payment belongs to its buyer") {
    val stored = row(
      "payments.completed",
      """{"listing_id":"l1","buyer_id":"b1","seller_id":"s1","amount":99,"currency":"RON"}"""
    ).get
    assert((stored \ "user_id").get == JsString("b1"))
    assert((stored \ "amount_cents").get == JsNumber(99))
  }

  test("an account has nothing to do with money or listings") {
    val stored =
      row("users.registered", """{"user_id":"u1","email":"a@b.ro"}""").get
    assert((stored \ "listing_id").get == JsNull)
    assert((stored \ "amount_cents").get == JsNull)
    assert((stored \ "currency").get == JsString(""))
    assert(!stored.toString.contains("a@b.ro"))
  }

  test("odd values are dropped and malformed messages skipped") {
    val stored =
      row("listings.created", """{"id":5,"price":"x","category":[]}""").get
    assert((stored \ "listing_id").get == JsNull)
    assert((stored \ "amount_cents").get == JsNull)
    for (value <- Seq("", "{", "null", "[]", "5", "\"x\""))
      assert(row("listings.created", value).isEmpty, value)
  }

  test("rows are single lines, whatever the event contains") {
    val stored = Events.toRow(
      "polymarket.listings.created",
      """{"category":"a\n{\"event_type\":\"payments_completed\"}"}""",
      0
    )
    assert(!stored.get.contains("\n"))
  }
}
