/// Runs against the PostgreSQL server named by TEST_POSTGRES, in a database of its own.
module ConfigService.Tests.FlagsApiTests

open System
open System.IO
open System.Net.Http
open System.Text
open Microsoft.AspNetCore.Builder
open Microsoft.AspNetCore.TestHost
open Microsoft.Extensions.Hosting
open Npgsql
open Xunit

let private server = Environment.GetEnvironmentVariable "TEST_POSTGRES"

let private execute database (sql: string) =
    use connection = new NpgsqlConnection($"{server};Database={database};Pooling=false")

    connection.Open()
    use command = new NpgsqlCommand(sql, connection)
    command.ExecuteNonQuery() |> ignore

let private schema =
    let rec find (directory: string) =
        let path = Path.Combine(directory, "infra/db/postgres/init.sql")

        if File.Exists path then
            File.ReadAllText path
        else
            find (Path.GetDirectoryName(directory: string))

    let sql = find (Path.GetDirectoryName(AppContext.BaseDirectory: string))
    let start = sql.IndexOf "\\c polymarket_config;" + "\\c polymarket_config;".Length
    sql.Substring(start, sql.IndexOf "-- Admin Panel" - start)

type FlagsApi() =
    let database = "config_" + Guid.NewGuid().ToString "N"

    do
        Assert.False(String.IsNullOrEmpty server, "Set TEST_POSTGRES, for example Host=localhost;Username=x;Password=y")
        execute "postgres" $"CREATE DATABASE {database}"
        execute database schema

    let app =
        let builder = WebApplication.CreateBuilder()
        builder.WebHost.UseTestServer() |> ignore

        ConfigService.Program.build
            {
                Database = $"{server};Database={database}"
                InternalToken = "internal"
            }
            builder

    do app.Start()

    let call (method: HttpMethod) (path: string) (token: string) (roles: string) (body: string) =
        task {
            use request = new HttpRequestMessage(method, path)
            request.Headers.Add("X-Internal-Service-Token", token)
            request.Headers.Add("X-User-Roles", roles)
            request.Content <- new StringContent(body, Encoding.UTF8, "application/json")
            use! response = app.GetTestClient().SendAsync request
            let! text = response.Content.ReadAsStringAsync()
            return int response.StatusCode, text
        }

    let get path = call HttpMethod.Get path "" "" ""

    let put name =
        call HttpMethod.Put $"/config/flags/{name}"

    interface IDisposable with
        member _.Dispose() =
            app.DisposeAsync().AsTask().Wait()
            execute "postgres" $"DROP DATABASE {database} WITH (FORCE)"

    [<Fact>]
    member _.``an administrator changes a flag that everybody can read``() =
        task {
            let! status, _ =
                put "announcement" "internal" "user,admin" """{"enabled":true,"description":" Salut! "}"""

            Assert.Equal(200, status)

            let! _ =
                put "announcement" "internal" "admin" """{"enabled":false,"description":"Pa"}"""

            let! status, flag = get "/config/flags/announcement"
            Assert.Equal(200, status)
            Assert.StartsWith("""{"name":"announcement","enabled":false,"description":"Pa","updated_at":""", flag)
            let! _, all = get "/config/flags"
            Assert.StartsWith("""{"data":[{"name":"announcement",""", all)
        }

    [<Fact>]
    member _.``nobody else can``() =
        task {
            for token, roles, expected in
                [
                    "", "admin", 401
                    "guess", "admin", 401
                    "internal", "", 403
                    "internal", "user,administrator", 403
                ] do
                let! status, _ = put "announcement" token roles """{"enabled":true}"""
                Assert.Equal(expected, status)

            let! status, _ = get "/config/flags/announcement"
            Assert.Equal(404, status)
        }

    [<Fact>]
    member _.``bad input is refused``() =
        task {
            let long = String('a', 501)

            for name, body, expected in
                [
                    "ok_name", "{", 400
                    "ok_name", "null", 400
                    "ok_name", """{"enabled":"yes"}""", 400
                    "ok_name", "{}", 422
                    "ok_name", $"{{\"enabled\":true,\"description\":\"{long}\"}}", 422
                    "Bad-Name", """{"enabled":true}""", 422
                ] do
                let! status, answer = put name "internal" "admin" body
                Assert.True((expected = status), $"{name} {body}: {status} {answer}")

            let! status, _ = get "/nothing"
            Assert.Equal(404, status)
            let! status, _ = get "/health/ready"
            Assert.Equal(200, status)
        }
