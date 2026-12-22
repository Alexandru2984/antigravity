using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Web;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace PaymentService.Tests;

/// <summary>
/// The service on a real PostgreSQL database, with Stripe and listing-service replaced at the HTTP level.
/// </summary>
public sealed class Shop : WebApplicationFactory<Program>, IAsyncLifetime
{
    private const string WebhookSecret = "whsec_test";
    private static readonly string? Postgres = Environment.GetEnvironmentVariable("TEST_POSTGRES");
    private readonly string _database = $"payments_{Guid.NewGuid():N}";

    public Guid Seller { get; } = Guid.NewGuid();
    public bool StripeConfigured { get; init; } = true;
    public Func<HttpRequestMessage, string, HttpResponseMessage>? Listing { get; set; }
    public Func<string, HttpResponseMessage>? Stripe { get; set; }
    public List<(string Path, System.Collections.Specialized.NameValueCollection Form, string? Key)> StripeCalls { get; } = [];
    public RecordedEvents Events { get; } = new();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("DATABASE_URL", $"{Postgres};Database={_database}");
        builder.UseSetting("Kafka:BootstrapServers", "unused:9092");
        builder.UseSetting("INTERNAL_SERVICE_TOKEN", "internal");
        builder.UseSetting("FRONTEND_URL", "https://shop.test/");
        builder.UseSetting("LISTING_SERVICE_URL", "http://listings.test");
        builder.UseSetting("Stripe:SecretKey", StripeConfigured ? "sk_test_x" : "");
        builder.UseSetting("Stripe:WebhookSecret", StripeConfigured ? WebhookSecret : "");
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IEvents>(Events);
            services.AddHttpClient<Listings>().ConfigurePrimaryHttpMessageHandler(() => new Handler((request, _) =>
                Listing?.Invoke(request, request.RequestUri!.PathAndQuery) ?? Deal()));
            services.AddHttpClient("stripe").ConfigurePrimaryHttpMessageHandler(() => new Handler((request, body) =>
            {
                var path = request.RequestUri!.AbsolutePath;
                lock (StripeCalls)
                {
                    StripeCalls.Add((path, HttpUtility.ParseQueryString(body),
                        request.Headers.TryGetValues("Idempotency-Key", out var keys) ? keys.Single() : null));
                }

                return Stripe?.Invoke(path) ?? Reply(200, path.EndsWith("refunds")
                    ? """{"id":"re_1","object":"refund"}"""
                    : """{"id":"cs_1","object":"checkout.session","url":"https://checkout.stripe.test/cs_1"}""");
            }));
        });
    }

    public HttpResponseMessage Deal(long amount = 12_345, bool available = true) => Reply(200, JsonSerializer.Serialize(
        new { seller_id = Seller, title = "Bicicletă & cască", amount, currency = "RON", available, agreed = false }));

    public static HttpResponseMessage Reply(int status, string json) => new((HttpStatusCode)status)
    {
        Content = new StringContent(json, Encoding.UTF8, "application/json"),
    };

    public async Task<(int Status, JsonElement Body)> Call(
        Guid? user, HttpMethod method, string path, object? body = null, string token = "internal")
    {
        using var request = new HttpRequestMessage(method, path);
        if (user is not null)
        {
            request.Headers.Add("X-User-Id", user.ToString());
            request.Headers.Add("X-Internal-Service-Token", token);
        }

        request.Content = body is null ? null : JsonContent.Create(body);
        return await Send(request);
    }

    /// <summary>Starts a purchase and returns the id of its transaction.</summary>
    public async Task<string> Checkout(Guid buyer, string listing)
    {
        var (status, _) = await Call(buyer, HttpMethod.Post, "/payments/checkout", new { listing_id = listing });
        Assert.Equal(201, status);
        lock (StripeCalls)
        {
            return StripeCalls.Last(call => call.Path.EndsWith("sessions")).Form["client_reference_id"]!;
        }
    }

    public Task<(int Status, JsonElement Body)> Session(string type, string transaction, string intent, string paid = "paid") =>
        Webhook($"checkout.session.{type}", new
        {
            id = "cs_1",
            @object = "checkout.session",
            client_reference_id = transaction,
            payment_intent = intent,
            payment_status = paid,
        });

    public async Task<(int Status, JsonElement Body)> Webhook(
        string type, object data, string secret = WebhookSecret, int age = 0)
    {
        var json = JsonSerializer.Serialize(new
        {
            id = "evt_1",
            @object = "event",
            api_version = "2020-08-27",
            type,
            data = new Dictionary<string, object> { ["object"] = data },
        });
        var time = DateTimeOffset.UtcNow.ToUnixTimeSeconds() - age;
        var signature = Convert.ToHexStringLower(
            HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{time}.{json}")));
        using var request = new HttpRequestMessage(HttpMethod.Post, "/payments/webhook");
        request.Headers.Add("Stripe-Signature", $"t={time},v1={signature}");
        request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        return await Send(request);
    }

    private async Task<(int, JsonElement)> Send(HttpRequestMessage request)
    {
        using var response = await CreateClient().SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        return ((int)response.StatusCode, text == "" ? default : JsonDocument.Parse(text).RootElement);
    }

    public async Task InitializeAsync()
    {
        Assert.False(string.IsNullOrEmpty(Postgres), "Set TEST_POSTGRES, for example Host=localhost;Username=x;Password=y");
        await Execute("postgres", $"CREATE DATABASE {_database}");
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(root!.FullName, "infra/db/postgres/init.sql")))
        {
            root = root.Parent;
        }

        var sql = await File.ReadAllTextAsync(Path.Combine(root.FullName, "infra/db/postgres/init.sql"));
        sql = sql.Split("\\c polymarket_payments;")[1].Split("-- Chat Service")[0];
        await Execute(_database, sql);
        await Execute(_database, sql); // it runs again on every deployment
    }

    async Task IAsyncLifetime.DisposeAsync()
    {
        await DisposeAsync();
        await Execute("postgres", $"DROP DATABASE {_database} WITH (FORCE)");
    }

    private static async Task Execute(string database, string sql)
    {
        await using var connection = new NpgsqlConnection($"{Postgres};Database={database};Pooling=false");
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }

    private sealed class Handler(Func<HttpRequestMessage, string, HttpResponseMessage> reply) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel) =>
            reply(request, request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancel));
    }
}

public class RecordedEvents : IEvents
{
    private readonly List<(string Topic, JsonElement Payload)> _published = [];

    public bool Broken { get; set; }

    public Task Publish(string topic, string key, object payload, CancellationToken cancel)
    {
        if (Broken)
        {
            throw new InvalidOperationException("Kafka is down");
        }

        lock (_published)
        {
            _published.Add((topic, JsonSerializer.SerializeToElement(payload, Json.Options)));
        }

        return Task.CompletedTask;
    }

    public List<JsonElement> About(string transaction)
    {
        lock (_published)
        {
            return [.. _published.Select(e => e.Payload).Where(p => p.ToString().Contains(transaction))];
        }
    }

    public List<string> Types(string transaction) =>
        [.. About(transaction).Select(p => (p.TryGetProperty("type", out var type) ? type : p.GetProperty("event")).GetString()!)];
}
