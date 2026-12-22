package com.polymarket.profile

import com.auth0.jwt.JWT
import com.auth0.jwt.algorithms.Algorithm
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import java.io.File
import java.security.KeyPairGenerator
import java.security.interfaces.RSAPrivateKey
import java.time.Instant
import java.util.Base64
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Runs against the PostgreSQL named by PROFILE_DATABASE_URL, in a schema of its own. */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@EnabledIfEnvironmentVariable(named = "PROFILE_DATABASE_URL", matches = ".+")
class ProfileApiTest {
    private val schema = "test_" + UUID.randomUUID().toString().replace("-", "")
    private val dataSource by lazy { dataSource(System::getenv, schema) }
    private val profiles by lazy { ProfileRepository(dataSource) }
    private val events by lazy { AccountEvents("unused", profiles) }
    private val keys = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
    private val pem = "-----BEGIN PUBLIC KEY-----\\n" +
        Base64.getEncoder().encodeToString(keys.public.encoded) + "\\n-----END PUBLIC KEY-----"

    @BeforeAll
    fun createSchema() {
        val sql = File("../../infra/db/postgres/init.sql").readText()
            .substringAfter("\\c polymarket_profiles;")
            .substringBefore("-- Payment Service")
            .replace("CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";", "")
        dataSource.connection.use { connection ->
            connection.createStatement().use { it.execute("CREATE SCHEMA $schema") }
            repeat(2) { connection.createStatement().use { it.execute(sql) } }
        }
    }

    @AfterAll
    fun dropSchema() {
        dataSource.connection.use { c -> c.createStatement().use { it.execute("DROP SCHEMA $schema CASCADE") } }
        dataSource.close()
    }

    private fun token(user: UUID, type: String = "access", expires: Instant = Instant.now().plusSeconds(60), vararg roles: String) =
        JWT.create().withIssuer("polymarket").withSubject(user.toString()).withClaim("typ", type)
            .withClaim("roles", roles.toList()).withExpiresAt(expires)
            .sign(Algorithm.RSA256(null, keys.private as RSAPrivateKey))

    private fun api(test: suspend ApplicationTestBuilder.() -> Unit) = testApplication {
        application { profileModule(profiles, accessTokenVerifier(pem)) }
        test()
    }

    private suspend fun ApplicationTestBuilder.call(path: String, token: String? = null, body: String? = null): Pair<Int, JsonObject> {
        val response = if (body == null) {
            client.get(path) { token?.let { header("Authorization", "Bearer $it") } }
        } else {
            client.put(path) {
                token?.let { header("Authorization", "Bearer $it") }
                header("Content-Type", "application/json")
                setBody(body)
            }
        }
        val text = response.bodyAsText()
        return response.status.value to if (text.isEmpty()) JsonObject(emptyMap()) else Json.parseToJsonElement(text).jsonObject
    }

    private fun JsonObject.text(name: String) = getValue(name).jsonPrimitive.content

    @Test
    fun `an account gets a profile that it can edit field by field`() = api {
        val user = UUID.randomUUID()
        repeat(2) { events.handle("polymarket.users.registered", """{"user_id":"$user","ts":"2026-01-02T03:04:05.123Z"}""") }

        val (status, saved) = call("/me/profile", token(user), """{"display_name":"Ana","phone":"0721 234 567"}""")
        assertEquals(200, status)
        assertEquals("0721 234 567", saved.text("phone"))

        call("/me/profile", token(user), """{"location":"Cluj"}""")
        val (_, public) = call("/profiles/$user")
        assertEquals("Ana", public.text("display_name"))
        assertEquals("Cluj", public.text("location"))
        assertEquals("true", public.text("has_phone"))
        assertEquals("2026-01-02T03:04:05.123Z", public.text("member_since"))
        assertFalse("0721" in public.toString())

        assertEquals(401, call("/profiles/$user/phone").first)
        assertEquals("0721 234 567", call("/profiles/$user/phone", token(UUID.randomUUID())).second.text("phone"))

        call("/me/profile", token(user), """{"phone":null}""")
        assertEquals(404, call("/profiles/$user/phone", token(user)).first)
    }

    @Test
    fun `profiles can be read in batches`() = api {
        val users = List(3) { UUID.randomUUID().also(profiles::create) }
        val ids = (users + UUID.randomUUID()).joinToString(",") + ",nonsense,"
        val found = call("/profiles?ids=$ids").second.getValue("data").jsonArray.map { it.jsonObject.text("id") }
        assertEquals(users.map(UUID::toString).toSet(), found.toSet())
        assertEquals(0, call("/profiles").second.getValue("data").jsonArray.size)
    }

    @Test
    fun `only administrators verify sellers`() = api {
        val user = UUID.randomUUID().also(profiles::create)
        val path = "/profiles/$user/verification"
        assertEquals(401, call(path, null, """{"verified":true}""").first)
        assertEquals(403, call(path, token(user), """{"verified":true}""").first)
        assertEquals(403, call(path, token(user, roles = arrayOf("superadmin")), """{"verified":true}""").first)
        call("/me/profile", token(user), """{"is_verified":true}""")
        assertEquals("false", call("/profiles/$user").second.text("is_verified"))

        val admin = token(UUID.randomUUID(), roles = arrayOf("user", "admin"))
        assertEquals(204, call(path, admin, """{"verified":true}""").first)
        assertEquals("true", call("/profiles/$user").second.text("is_verified"))
        assertEquals(404, call("/profiles/${UUID.randomUUID()}/verification", admin, """{"verified":true}""").first)
    }

    @Test
    fun `only fresh access tokens count`() = api {
        val user = UUID.randomUUID()
        assertEquals(200, call("/me/profile", token(user)).first)
        assertEquals(401, call("/me/profile").first)
        assertEquals(401, call("/me/profile", token(user, type = "refresh")).first)
        assertEquals(401, call("/me/profile", token(user, expires = Instant.now().minusSeconds(5))).first)
        assertEquals(401, call("/me/profile", token(user).dropLast(4) + "AAAA").first)
    }

    @Test
    fun `mistakes get a clear answer without internals`() = api {
        val user = UUID.randomUUID()
        val (status, body) = call("/me/profile", token(user), """{"avatar_url":"javascript:alert(1)"}""")
        assertEquals(422, status)
        assertEquals("must be an uploaded image", body.getValue("details").jsonObject.text("avatar_url"))
        for (malformed in listOf("", "{", "[]", "\"x\"")) {
            val (code, error) = call("/me/profile", token(user), malformed)
            assertEquals(400, code, malformed)
            assertEquals("bad_request", error.text("error"))
        }
        assertEquals(404 to "not_found", call("/profiles/nobody").let { it.first to it.second.text("error") })
        assertEquals(404, call("/nope").first)
        assertEquals(200, call("/health/ready").first)
    }

    @Test
    fun `a deleted account leaves nothing behind`() = api {
        val user = UUID.randomUUID().also(profiles::create)
        for (malformed in listOf("", "{}", """{"user_id":"x","ts":"y"}""")) events.handle("polymarket.users.deleted", malformed)
        assertEquals(200, call("/profiles/$user").first)
        repeat(2) { events.handle("polymarket.users.deleted", """{"user_id":"$user","ts":"2026-01-02T03:04:05Z"}""") }
        assertEquals(404, call("/profiles/$user").first)
    }
}
