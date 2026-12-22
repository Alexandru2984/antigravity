package com.polymarket.stream

import java.net.URI
import java.net.http.{HttpClient, HttpRequest, HttpResponse}
import java.time.Duration
import scala.concurrent.{ExecutionContext, Future}
import scala.jdk.FutureConverters._

/** Inserts through ClickHouse's HTTP interface. */
class ClickHouse(url: String, user: String, password: String)(implicit
    ec: ExecutionContext
) {
  private val http =
    HttpClient.newBuilder.connectTimeout(Duration.ofSeconds(5)).build

  // Parses dates such as 2026-12-22T10:00:00.123Z.
  private val target = URI.create(
    s"$url/?date_time_input_format=best_effort" +
      "&query=INSERT%20INTO%20events%20FORMAT%20JSONEachRow"
  )

  def insert(rows: Seq[String]): Future[Unit] =
    if (rows.isEmpty) Future.unit
    else {
      val request = HttpRequest
        .newBuilder(target)
        .timeout(Duration.ofSeconds(30))
        .header("X-ClickHouse-User", user)
        .header("X-ClickHouse-Key", password)
        .header("X-ClickHouse-Database", "polymarket_analytics")
        .POST(HttpRequest.BodyPublishers.ofString(rows.mkString("\n")))
        .build
      http
        .sendAsync(request, HttpResponse.BodyHandlers.ofString)
        .asScala
        .map { response =>
          if (response.statusCode != 200)
            throw new IllegalStateException(
              s"ClickHouse answered ${response.statusCode}: ${response.body.take(300)}"
            )
        }
    }
}
