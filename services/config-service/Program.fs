module ConfigService.Program

open System
open System.Security.Cryptography
open System.Text
open System.Text.Json
open System.Text.RegularExpressions
open Giraffe
open Microsoft.AspNetCore.Builder
open Microsoft.AspNetCore.Http
open Microsoft.Extensions.DependencyInjection
open Microsoft.Extensions.Logging
open Npgsql
open ConfigService.FeatureFlags

type Settings =
    {
        Database: string
        InternalToken: string
    }

let private jsonOptions =
    JsonSerializerOptions(JsonSerializerDefaults.Web, PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower)

let private problem status (error: string) (message: string) : HttpHandler =
    setStatusCode status >=> json {| error = error; message = message |}

// ── Handlers ──────────────────────────────────────────────────

let private sameSecret (expected: string) (actual: string) =
    let hash (text: string) =
        SHA256.HashData(Encoding.UTF8.GetBytes text)

    CryptographicOperations.FixedTimeEquals(hash expected, hash actual)

/// The gateway proves itself with the internal token and vouches for the roles.
let private requireAdmin (settings: Settings) : HttpHandler =
    fun next ctx ->
        let header (name: string) = ctx.Request.Headers[name].ToString()

        let roles = (header "X-User-Roles").Split(',', StringSplitOptions.TrimEntries)

        if not (sameSecret settings.InternalToken (header "X-Internal-Service-Token")) then
            problem 401 "unauthorized" "Authentication required" earlyReturn ctx
        elif not (Array.contains "admin" roles) then
            problem 403 "forbidden" "Administrators only" earlyReturn ctx
        else
            next ctx

let private listFlags (database: NpgsqlDataSource) : HttpHandler =
    fun next ctx ->
        task {
            let! flags = getAll database
            return! json {| data = flags |} next ctx
        }

let private showFlag (database: NpgsqlDataSource) (name: string) : HttpHandler =
    fun next ctx ->
        task {
            match! getByName database name with
            | Some flag -> return! json flag next ctx
            | None -> return! problem 404 "not_found" "Not found" next ctx
        }

[<CLIMutable>]
type FlagInput =
    {
        Enabled: Nullable<bool>
        Description: string
    }

let private saveFlag (database: NpgsqlDataSource) (name: string) : HttpHandler =
    fun next ctx ->
        task {
            let! input =
                task {
                    try
                        let! input =
                            JsonSerializer.DeserializeAsync<FlagInput>(ctx.Request.Body, jsonOptions)

                        return if isNull (box input) then None else Some input
                    with :? JsonException ->
                        return None
                }

            match input with
            | None -> return! problem 400 "bad_request" "The request body is malformed" next ctx
            | Some input ->
                let description = (string input.Description).Trim()

                if not (Regex.IsMatch(name, @"^[a-z][a-z0-9_]{1,49}\z")) then
                    return! problem 422 "validation_failed" "Names use a-z, 0-9 and _" next ctx
                elif not input.Enabled.HasValue then
                    return! problem 422 "validation_failed" "enabled is required" next ctx
                elif description.Length > 500 then
                    return! problem 422 "validation_failed" "The description is too long" next ctx
                else
                    let! flag = upsert database name input.Enabled.Value description
                    return! json flag next ctx
        }

let private ready (database: NpgsqlDataSource) : HttpHandler =
    fun next ctx ->
        task {
            use query = database.CreateCommand "SELECT 1"
            let! _ = query.ExecuteNonQueryAsync()
            return! json {| status = "ok" |} next ctx
        }

// ── Routes ────────────────────────────────────────────────────

let private webApp settings database : HttpHandler =
    choose
        [
            GET
            >=> choose
                    [
                        route "/health"
                        >=> json
                                {|
                                    status = "ok"
                                    service = "config-service"
                                |}
                        route "/health/ready" >=> ready database
                        route "/config/flags" >=> listFlags database
                        routef "/config/flags/%s" (showFlag database)
                    ]
            PUT
            >=> routef "/config/flags/%s" (fun name -> requireAdmin settings >=> saveFlag database name)
            problem 404 "not_found" "Not found"
        ]

let private onError (error: exn) (logger: ILogger) : HttpHandler =
    logger.LogError(error, "Request failed")

    clearResponse >=> problem 500 "internal_server_error" "Something went wrong"

let build (settings: Settings) (builder: WebApplicationBuilder) : WebApplication =
    // The image has no Kerberos libraries, and nothing here uses them.
    let connection =
        NpgsqlConnectionStringBuilder(settings.Database, GssEncryptionMode = GssEncryptionMode.Disable)

    builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning) |> ignore
    builder.Services.AddSingleton(NpgsqlDataSource.Create connection) |> ignore

    builder.Services.AddSingleton<Json.ISerializer>(Json.Serializer jsonOptions)
    |> ignore

    builder.Services.AddGiraffe() |> ignore

    let app = builder.Build()
    app.UseGiraffeErrorHandler onError |> ignore
    app.UseGiraffe(webApp settings (app.Services.GetRequiredService<NpgsqlDataSource>()))
    app

[<EntryPoint>]
let main args =
    let builder = WebApplication.CreateBuilder args

    let required (name: string) =
        match builder.Configuration[name] with
        | null
        | "" -> failwith $"{name} is required"
        | value -> value

    let settings =
        {
            Database = required "DATABASE_URL"
            InternalToken = required "INTERNAL_SERVICE_TOKEN"
        }

    let port =
        builder.Configuration["PORT"] |> Option.ofObj |> Option.defaultValue "4014"

    (build settings builder).Run $"http://+:{port}"
    0
