package com.polymarket.profile

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ParseChangesTest {
    private fun parse(json: String) = parseChanges(Json.parseToJsonElement(json).jsonObject)

    @Test
    fun `absent fields stay, null and blank ones are cleared`() {
        val changes = parse("""{"display_name":"  Ana  ","bio":null,"location":"  ","is_verified":true}""")
        assertEquals(emptyMap(), changes.errors)
        assertEquals(
            mapOf(Profiles.displayName to "Ana", Profiles.bio to null, Profiles.location to null),
            changes.values,
        )
    }

    @Test
    fun `bad values are refused`() {
        val image = "/api/v1/images/6f9619ff-8b86-4d01-b42d-00cf4fc964ff"
        for ((field, value) in listOf(
            "display_name" to "\"A\"",
            "display_name" to "\"${"a".repeat(61)}\"",
            "display_name" to "\"Ana\\nPop\"",
            "display_name" to "\"Ana\\u0000\"",
            "display_name" to "5",
            "bio" to "\"${"a".repeat(1001)}\"",
            "bio" to "[]",
            "phone" to "\"call me\"",
            "phone" to "\"12\"",
            "avatar_url" to "\"javascript:alert(1)\"",
            "avatar_url" to "\"https://tracker.example/pixel.png\"",
            "avatar_url" to "\"$image.svg\"",
            "avatar_url" to "\"$image.webp?x\"",
        )) {
            assertEquals(setOf(field), parse("""{"$field":$value}""").errors.keys, value)
        }
        for (value in listOf("$image.webp", "${image}_sm.webp")) {
            assertEquals(emptyMap(), parse("""{"avatar_url":"$value"}""").errors)
        }
        assertEquals(emptyMap(), parse("""{"phone":"+40 721 234 567"}""").errors)
    }

    @Test
    fun `only complete UUIDs identify users`() {
        assertNull("1-1-1-1-1".toUuidOrNull())
        assertNull("6f9619ff-8b86-4d01-b42d-00cf4fc964ff ".toUuidOrNull())
        assertEquals("6f9619ff-8b86-4d01-b42d-00cf4fc964ff", "6F9619FF-8B86-4D01-B42D-00CF4FC964FF".toUuidOrNull().toString())
    }
}
