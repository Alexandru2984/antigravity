import org.apache.pekko.actor.ActorSystem
import org.apache.pekko.http.scaladsl.Http
import org.apache.pekko.http.scaladsl.model._
import org.apache.pekko.http.scaladsl.server.Directives._
import org.apache.pekko.http.scaladsl.server.Route

object ScalaService {
  val StatusJson = "{\"status\":\"ok\", \"service\":\"scala-pekko-http\"}"

  def route: Route =
    concat(
      pathSingleSlash {
        get {
          complete(HttpEntity(ContentTypes.`application/json`, StatusJson))
        }
      },
      path("health") {
        get {
          complete(HttpEntity(ContentTypes.`application/json`, StatusJson))
        }
      }
    )

  def port(env: Map[String, String]): Int =
    env.getOrElse("PORT", "4058").toInt
}

object Main {
  def main(args: Array[String]): Unit = {
    implicit val system = ActorSystem("scala-system")
    Http().newServerAt("0.0.0.0", ScalaService.port(sys.env)).bind(ScalaService.route)
  }
}
