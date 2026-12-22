package com.polymarket.profile

import com.auth0.jwt.JWT
import com.auth0.jwt.JWTVerifier
import com.auth0.jwt.algorithms.Algorithm
import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.application.log
import io.ktor.server.auth.Authentication
import io.ktor.server.auth.jwt.JWTPrincipal
import io.ktor.server.auth.jwt.jwt
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.plugins.BadRequestException
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.request.ContentTransformationException
import io.ktor.server.response.respond
import kotlinx.serialization.json.Json
import java.security.KeyFactory
import java.security.interfaces.RSAPublicKey
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

fun main() {
    val profiles = ProfileRepository(dataSource(System::getenv))
    AccountEvents(required(System::getenv, "KAFKA_BROKERS"), profiles).start()

    val verifier = accessTokenVerifier(required(System::getenv, "JWT_PUBLIC_KEY"))
    embeddedServer(Netty, port = System.getenv("PORT")?.toInt() ?: 4007) {
        profileModule(profiles, verifier)
    }.start(wait = true)
}

fun Application.profileModule(profiles: ProfileRepository, verifier: JWTVerifier) {
    install(ContentNegotiation) { json(Json { explicitNulls = true }) }

    install(StatusPages) {
        exception<BadRequestException> { call, _ -> call.respond(badRequest, malformed) }
        exception<ContentTransformationException> { call, _ -> call.respond(badRequest, malformed) }
        exception<Throwable> { call, cause ->
            call.application.log.error("Request failed", cause)
            call.respond(
                HttpStatusCode.InternalServerError,
                ErrorBody("internal_server_error", "Something went wrong"),
            )
        }
        status(HttpStatusCode.NotFound) { call, _ ->
            call.respond(HttpStatusCode.NotFound, ErrorBody("not_found", "Not found"))
        }
        status(HttpStatusCode.UnsupportedMediaType) { call, status ->
            call.respond(status, ErrorBody("unsupported_media_type", "Send JSON"))
        }
    }

    install(Authentication) {
        jwt {
            verifier(verifier)
            validate { credential -> credential.subject?.toUuidOrNull()?.let { JWTPrincipal(credential.payload) } }
            challenge { _, _ ->
                call.respond(HttpStatusCode.Unauthorized, ErrorBody("unauthorized", "Authentication required"))
            }
        }
    }

    profileRoutes(profiles)
}

private val badRequest = HttpStatusCode.BadRequest
private val malformed = ErrorBody("bad_request", "The request body is malformed")

fun required(env: (String) -> String?, name: String): String =
    env(name)?.takeIf { it.isNotBlank() } ?: error("$name env var required")

fun dataSource(env: (String) -> String?, schemaName: String? = null) = HikariDataSource(
    HikariConfig().apply {
        jdbcUrl = env("PROFILE_DATABASE_URL") ?: "jdbc:postgresql://localhost:5432/polymarket_profiles"
        username = env("POSTGRES_USER") ?: "polymarket"
        password = required(env, "POSTGRES_PASSWORD")
        schema = schemaName
        maximumPoolSize = 10
        connectionTimeout = 5_000
    },
)

/** Accepts the RS256 access tokens issued by auth-service, and only those. */
fun accessTokenVerifier(publicKeyPem: String): JWTVerifier {
    val key = publicKeyPem
        .replace("\\n", "")
        .replace(Regex("-----(BEGIN|END) PUBLIC KEY-----|\\s"), "")
        .let(Base64.getDecoder()::decode)
        .let { KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(it)) as RSAPublicKey }

    return JWT.require(Algorithm.RSA256(key, null))
        .withIssuer("polymarket")
        .withClaim("typ", "access")
        .withClaimPresence("exp")
        .build()
}
