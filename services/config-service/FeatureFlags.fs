/// Switches that change the site without a deployment, stored in the
/// feature_flags table that infra/db/postgres/init.sql creates.
module ConfigService.FeatureFlags

open System
open System.Data.Common
open System.Text.Json
open Npgsql

type FeatureFlag =
    {
        Name: string
        Enabled: bool
        Description: string
        UpdatedAt: DateTime
    }

let private columns = "key, enabled, COALESCE(description, ''), updated_at"

let private readFlag (row: DbDataReader) =
    {
        Name = row.GetString 0
        Enabled = row.GetBoolean 1
        Description = row.GetString 2
        UpdatedAt = row.GetDateTime 3
    }

let private command (database: NpgsqlDataSource) (sql: string) (parameters: obj list) =
    let command = database.CreateCommand sql

    for value in parameters do
        command.Parameters.Add(NpgsqlParameter(Value = value)) |> ignore

    command

let getAll database =
    task {
        use query = command database $"SELECT {columns} FROM feature_flags ORDER BY key" []

        use! rows = query.ExecuteReaderAsync()
        let flags = ResizeArray()

        while rows.Read() do
            flags.Add(readFlag rows)

        return List.ofSeq flags
    }

let getByName database (name: string) =
    task {
        use query =
            command database $"SELECT {columns} FROM feature_flags WHERE key = $1" [ name ]

        use! rows = query.ExecuteReaderAsync()
        return if rows.Read() then Some(readFlag rows) else None
    }

let upsert database (name: string) (enabled: bool) (description: string) =
    task {
        use query =
            command
                database
                $"INSERT INTO feature_flags (key, value, enabled, description)
                  VALUES ($1, $2::jsonb, $3, $4)
                  ON CONFLICT (key) DO UPDATE
                      SET value = EXCLUDED.value, enabled = EXCLUDED.enabled,
                          description = EXCLUDED.description, updated_at = NOW()
                  RETURNING {columns}"
                [ name; JsonSerializer.Serialize {| enabled = enabled |}; enabled; description ]

        use! row = query.ExecuteReaderAsync()
        row.Read() |> ignore
        return readFlag row
    }
