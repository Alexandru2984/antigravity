package com.polymarket.profile

import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone
import org.jetbrains.exposed.v1.jdbc.Database
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.update
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import javax.sql.DataSource

/** Created by infra/db/postgres/init.sql. */
object Profiles : Table("profiles") {
    val userId = javaUUID("user_id")
    val displayName = varchar("display_name", 255).nullable()
    val bio = text("bio").nullable()
    val avatarUrl = varchar("avatar_url", 500).nullable()
    val phone = varchar("phone", 30).nullable()
    val location = varchar("location", 255).nullable()
    val isVerified = bool("is_verified")
    val createdAt = timestampWithTimeZone("created_at")
    val updatedAt = timestampWithTimeZone("updated_at")

    override val primaryKey = PrimaryKey(userId)
}

class ProfileRepository(dataSource: DataSource) {
    private val database = Database.connect(dataSource)

    fun find(userId: UUID): ResultRow? = transaction(database) {
        Profiles.selectAll().where { Profiles.userId eq userId }.singleOrNull()
    }

    fun find(userIds: List<UUID>): List<ResultRow> = transaction(database) {
        Profiles.selectAll().where { Profiles.userId inList userIds }.toList()
    }

    /** Profiles normally appear when the account does; see [AccountEvents]. */
    fun create(userId: UUID, since: OffsetDateTime = now()): Unit = transaction(database) { insert(userId, since) }

    fun change(userId: UUID, changes: Map<Column<String?>, String?>): ResultRow = transaction(database) {
        insert(userId, now())
        Profiles.update({ Profiles.userId eq userId }) { row ->
            changes.forEach { (column, value) -> row[column] = value }
            row[updatedAt] = now()
        }
        Profiles.selectAll().where { Profiles.userId eq userId }.single()
    }

    fun setVerified(userId: UUID, verified: Boolean): Boolean = transaction(database) {
        Profiles.update({ Profiles.userId eq userId }) { it[isVerified] = verified } > 0
    }

    fun delete(userId: UUID): Unit = transaction(database) {
        Profiles.deleteWhere { Profiles.userId eq userId }
    }

    fun ping(): Unit = transaction(database) { exec("SELECT 1") {} }

    private fun insert(id: UUID, since: OffsetDateTime) {
        Profiles.insertIgnore {
            it[userId] = id
            it[isVerified] = false
            it[createdAt] = since
            it[updatedAt] = since
        }
    }

    private fun now() = OffsetDateTime.now(ZoneOffset.UTC)
}
