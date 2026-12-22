package com.polymarket.profile

import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.auth.authenticate
import io.ktor.server.auth.jwt.JWTPrincipal
import io.ktor.server.auth.principal
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.routing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.ResultRow
import java.util.UUID

private const val MAX_BATCH = 50

@Serializable
data class ErrorBody(val error: String, val message: String, val details: Map<String, String>? = null)

/** What everybody may see. The phone number is deliberately reduced to a flag. */
@Serializable
data class PublicProfile(
    val id: String,
    @SerialName("display_name") val displayName: String?,
    val bio: String?,
    @SerialName("avatar_url") val avatarUrl: String?,
    val location: String?,
    @SerialName("is_verified") val isVerified: Boolean,
    @SerialName("has_phone") val hasPhone: Boolean,
    @SerialName("member_since") val memberSince: String?,
)

@Serializable
data class OwnProfile(val profile: PublicProfile, val phone: String?)

@Serializable
data class Batch(val data: List<PublicProfile>)

@Serializable
data class Phone(val phone: String)

@Serializable
data class Verification(val verified: Boolean)

fun Application.profileRoutes(profiles: ProfileRepository) = routing {
    suspend fun <T> db(query: ProfileRepository.() -> T): T = withContext(Dispatchers.IO) { profiles.query() }

    get("/health") { call.respond(mapOf("status" to "ok", "service" to "profile-service")) }
    get("/health/ready") {
        db { ping() }
        call.respond(mapOf("status" to "ok"))
    }

    get("/profiles") {
        val ids = call.request.queryParameters["ids"].orEmpty()
            .split(",")
            .mapNotNull(String::toUuidOrNull)
            .distinct()
            .take(MAX_BATCH)
        call.respond(Batch(db { find(ids) }.map(::publicProfile)))
    }

    get("/profiles/{userId}") {
        val row = call.userId()?.let { db { find(it) } }
        if (row == null) call.respond(HttpStatusCode.NotFound) else call.respond(publicProfile(row))
    }

    authenticate {
        // Signed-in visitors only, which keeps the number away from crawlers.
        get("/profiles/{userId}/phone") {
            val phone = call.userId()?.let { db { find(it) } }?.get(Profiles.phone)
            if (phone == null) call.respond(HttpStatusCode.NotFound) else call.respond(Phone(phone))
        }

        put("/profiles/{userId}/verification") {
            val roles = call.jwt().payload.getClaim("roles").asList(String::class.java).orEmpty()
            if ("admin" !in roles) {
                call.respond(HttpStatusCode.Forbidden, ErrorBody("forbidden", "Administrators only"))
                return@put
            }
            val body = call.receive<Verification>()
            val found = call.userId()?.let { db { setVerified(it, body.verified) } } ?: false
            call.respond(if (found) HttpStatusCode.NoContent else HttpStatusCode.NotFound)
        }

        get("/me/profile") {
            val id = call.jwt().subject!!.toUuidOrNull()!!
            val row = db { find(id) }
            call.respond(
                if (row != null) {
                    ownProfile(row)
                } else {
                    OwnProfile(PublicProfile(id.toString(), null, null, null, null, false, false, null), null)
                },
            )
        }

        put("/me/profile") {
            val changes = parseChanges(call.receive<JsonObject>())
            if (changes.errors.isNotEmpty()) {
                call.respond(
                    HttpStatusCode.UnprocessableEntity,
                    ErrorBody("validation_failed", "The profile is invalid", changes.errors),
                )
                return@put
            }
            val id = call.jwt().subject!!.toUuidOrNull()!!
            call.respond(ownProfile(db { change(id, changes.values) }))
        }
    }
}

private class Rule(val column: Column<String?>, val message: String, val isValid: (String) -> Boolean)

private val AVATAR = Regex("/api/v1/images/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(_md|_sm)?\\.webp")
private val PHONE = Regex("\\+?[0-9][0-9 ]{5,18}[0-9]")

private val RULES = mapOf(
    "display_name" to Rule(Profiles.displayName, "must have 2 to 60 characters") { it.length in 2..60 && '\n' !in it },
    "bio" to Rule(Profiles.bio, "must have at most 1000 characters") { it.length <= 1000 },
    "location" to Rule(Profiles.location, "must have at most 100 characters") { it.length <= 100 && '\n' !in it },
    "phone" to Rule(Profiles.phone, "must be a phone number", PHONE::matches),
    // Anything else could track visitors or run scripts.
    "avatar_url" to Rule(Profiles.avatarUrl, "must be an uploaded image", AVATAR::matches),
)

class Changes(val values: Map<Column<String?>, String?>, val errors: Map<String, String>)

/** Fields that are absent stay as they are; null or blank text clears them. */
fun parseChanges(body: JsonObject): Changes {
    val values = mutableMapOf<Column<String?>, String?>()
    val errors = mutableMapOf<String, String>()
    for ((name, rule) in RULES) {
        val json = body[name] ?: continue
        val text = (json as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()
        when {
            json is JsonNull || text == "" -> values[rule.column] = null
            text == null -> errors[name] = "must be text"
            text.any { it.isISOControl() && it != '\n' } -> errors[name] = "must not contain control characters"
            !rule.isValid(text) -> errors[name] = rule.message
            else -> values[rule.column] = text
        }
    }
    return Changes(values, errors)
}

private fun publicProfile(row: ResultRow) = PublicProfile(
    id = row[Profiles.userId].toString(),
    displayName = row[Profiles.displayName],
    bio = row[Profiles.bio],
    avatarUrl = row[Profiles.avatarUrl],
    location = row[Profiles.location],
    isVerified = row[Profiles.isVerified],
    hasPhone = row[Profiles.phone] != null,
    memberSince = row[Profiles.createdAt].toInstant().toString(),
)

private fun ownProfile(row: ResultRow) = OwnProfile(publicProfile(row), row[Profiles.phone])

private fun ApplicationCall.jwt(): JWTPrincipal = principal<JWTPrincipal>()!!

private fun ApplicationCall.userId(): UUID? = parameters["userId"]?.toUuidOrNull()

private val UUID_TEXT = Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")

/** UUID.fromString alone also accepts shortened forms such as "1-1-1-1-1". */
fun String.toUuidOrNull(): UUID? = takeIf(UUID_TEXT::matches)?.let(UUID::fromString)
