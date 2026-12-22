using Microsoft.AspNetCore.Diagnostics;
using Npgsql;
using PaymentService;
using Stripe;

var builder = WebApplication.CreateBuilder(args);
var settings = Settings.From(builder.Configuration);

builder.WebHost.UseUrls($"http://+:{builder.Configuration["PORT"] ?? "4006"}");
builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.AddServerHeader = false;
    kestrel.Limits.MaxRequestBodySize = 16 * 1024;
});
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning).AddFilter("System.Net.Http", LogLevel.Warning);
builder.Services.ConfigureHttpJsonOptions(json =>
    json.SerializerOptions.PropertyNamingPolicy = Json.Options.PropertyNamingPolicy);

builder.Services.AddSingleton(settings);
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(
    // The image has no Kerberos libraries, and nothing here uses them.
    new NpgsqlConnectionStringBuilder(settings.Database) { GssEncryptionMode = GssEncryptionMode.Disable }));
builder.Services.AddSingleton<Transactions>();
builder.Services.AddSingleton<IEvents, KafkaEvents>();
builder.Services.AddHttpClient<Listings>(http =>
{
    http.BaseAddress = settings.ListingService;
    http.Timeout = TimeSpan.FromSeconds(5);
    http.DefaultRequestHeaders.Add("X-Internal-Service-Token", settings.InternalToken);
});
if (settings.Stripe is { } stripe)
{
    builder.Services.AddHttpClient("stripe", http => http.Timeout = TimeSpan.FromSeconds(20));
    builder.Services.AddTransient<IStripeClient>(services => new StripeClient(
        stripe.SecretKey,
        httpClient: new SystemNetHttpClient(
            services.GetRequiredService<IHttpClientFactory>().CreateClient("stripe"))));
    builder.Services.AddTransient<Payments>();
}

var app = builder.Build();

app.UseExceptionHandler(errors => errors.Run(context =>
{
    var status = context.Features.Get<IExceptionHandlerFeature>()?.Error is BadHttpRequestException bad
        ? bad.StatusCode
        : 500;
    return Endpoints.Problem(
        status,
        status == 500 ? "internal_server_error" : "bad_request",
        status == 500 ? "Something went wrong" : "The request is malformed").ExecuteAsync(context);
}));
app.MapPayments(settings);
app.Run();

public partial class Program;
