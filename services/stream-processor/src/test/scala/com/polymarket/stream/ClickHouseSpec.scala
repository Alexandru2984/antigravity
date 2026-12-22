package com.polymarket.stream

import com.sun.net.httpserver.HttpServer
import org.scalatest.BeforeAndAfterAll
import org.scalatest.funsuite.AsyncFunSuite

import java.net.InetSocketAddress

class ClickHouseSpec extends AsyncFunSuite with BeforeAndAfterAll {
  @volatile private var status = 200
  @volatile private var seen = Seq.empty[String]

  private val server =
    HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0)
  server.createContext(
    "/",
    exchange => {
      val headers = exchange.getRequestHeaders
      seen = seen :+ Seq(
        exchange.getRequestURI.getQuery,
        headers.getFirst("X-ClickHouse-Key"),
        new String(exchange.getRequestBody.readAllBytes, "UTF-8")
      ).mkString("|")
      exchange.sendResponseHeaders(status, -1)
      exchange.close()
    }
  )
  server.start()

  override def afterAll(): Unit = server.stop(0)

  private val clickHouse =
    new ClickHouse(s"http://127.0.0.1:${server.getAddress.getPort}", "u", "p")

  test("rows are sent as one insert, failures are reported") {
    for {
      _ <- clickHouse.insert(Seq.empty)
      _ = assert(seen.isEmpty)
      _ <- clickHouse.insert(Seq("""{"a":"ă"}""", """{"a":2}"""))
      _ = assert(
        seen == Seq(
          "date_time_input_format=best_effort&query=INSERT INTO events FORMAT JSONEachRow|p|" +
            "{\"a\":\"ă\"}\n{\"a\":2}"
        )
      )
      _ = { status = 500 }
      failure <- clickHouse.insert(Seq("{}")).failed
    } yield assert(failure.getMessage.contains("500"))
  }
}
