using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Stripe;

namespace PaymentService;

public record CheckoutRequest(string? ListingId);

public static partial class Endpoints
{
    private const int PageSize = 20;
    private const int MaxWebhookBytes = 512 * 1024;

    [GeneratedRegex("^[0-9a-f]{24}\\z")]
    private static partial Regex ObjectId();

    public static void MapPayments(this WebApplication app, Settings settings)
    {
        app.MapGet("/health", () => Results.Ok(new { Status = "ok", Service = "payment-service" }));
        app.MapGet("/health/ready", async (Transactions transactions, CancellationToken cancel) =>
        {
            await transactions.Ping(cancel);
            return Results.Ok(new { Status = "ok" });
        });

        app.MapGet("/payments/config", () => Results.Ok(new { Enabled = settings.Stripe is not null }));

        app.MapPost("/payments/webhook", async (
            HttpRequest request, IServiceProvider services, ILogger<Payments> log, CancellationToken cancel) =>
        {
            if (settings.Stripe is null)
            {
                return Unavailable();
            }

            using var reader = new StreamReader(request.Body, Encoding.UTF8);
            var body = await reader.ReadToEndAsync(cancel);
            Event webhook;
            try
            {
                webhook = EventUtility.ConstructEvent(
                    body, request.Headers["Stripe-Signature"], settings.Stripe.WebhookSecret,
                    throwOnApiVersionMismatch: false);
            }
            catch (Exception error)
            {
                // Besides StripeException, a malformed header makes the library fail in assorted ways.
                log.LogWarning("Refused a webhook: {Reason}", error.Message);
                return Problem(400, "invalid_signature", "The webhook is not signed by Stripe");
            }

            // Failures surface as a 500 on purpose: Stripe then delivers the event again.
            await services.GetRequiredService<Payments>().Handle(webhook, cancel);
            return Results.Ok();
        }).WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(MaxWebhookBytes));

        var payments = app.MapGroup("/payments").AddEndpointFilter(async (context, next) =>
        {
            var headers = context.HttpContext.Request.Headers;
            if (!SameSecret(settings.InternalToken, headers["X-Internal-Service-Token"].ToString())
                || !Guid.TryParseExact(headers["X-User-Id"], "D", out var userId))
            {
                return Problem(401, "unauthorized", "Authentication required");
            }

            context.HttpContext.Items["user"] = userId;
            return await next(context);
        });

        payments.MapGet("/", async (int? page, Transactions transactions, HttpContext context, CancellationToken cancel) =>
        {
            var number = Math.Clamp(page ?? 1, 1, 1000);
            var found = await transactions.List(User(context), PageSize + 1, (number - 1) * PageSize, cancel);
            return Results.Ok(new
            {
                Data = found.Take(PageSize).Select(tx => View(tx, User(context))),
                Page = number,
                Limit = PageSize,
                HasNext = found.Count > PageSize,
            });
        });

        payments.MapGet("/{id:guid}", async (Guid id, Transactions transactions, HttpContext context, CancellationToken cancel) =>
            await transactions.Find(id, User(context), cancel) is { } tx
                ? Results.Ok(View(tx, User(context)))
                : NotFound());

        payments.MapPost("/checkout", async (
            CheckoutRequest input, Listings listings, IServiceProvider services, HttpContext context,
            ILogger<Payments> log, CancellationToken cancel) =>
        {
            if (settings.Stripe is null)
            {
                return Unavailable();
            }

            if (input.ListingId is not { } listingId || !ObjectId().IsMatch(listingId)
                || await listings.FindDeal(listingId, User(context), cancel) is not { } deal)
            {
                return NotFound();
            }

            if (deal.SellerId == User(context))
            {
                return Problem(403, "forbidden", "You cannot buy your own listing");
            }

            if (!deal.Available)
            {
                return Problem(409, "not_available", "The listing is no longer for sale");
            }

            try
            {
                var url = await services.GetRequiredService<Payments>()
                    .Checkout(listingId, User(context), deal, cancel);
                return Results.Json(new { Url = url }, statusCode: 201);
            }
            catch (StripeException error) when (error.StripeError?.Code is "amount_too_small" or "amount_too_large")
            {
                return Problem(422, error.StripeError.Code, "This amount cannot be paid by card");
            }
            catch (StripeException error)
            {
                log.LogError(error, "Stripe refused to open a checkout session");
                return Problem(502, "payment_provider_error", "The payment provider did not answer as expected");
            }
        });
    }

    private static object View(Transaction tx, Guid userId) => new
    {
        tx.Id,
        tx.ListingId,
        Title = tx.ListingTitle,
        Role = tx.BuyerId == userId ? "buyer" : "seller",
        OtherUserId = tx.BuyerId == userId ? tx.SellerId : tx.BuyerId,
        tx.Amount,
        tx.Currency,
        tx.Status,
        tx.CreatedAt,
    };

    private static Guid User(HttpContext context) => (Guid)context.Items["user"]!;

    private static IResult NotFound() => Problem(404, "not_found", "Not found");

    private static IResult Unavailable() =>
        Problem(503, "payments_unavailable", "Online payments are not set up");

    public static IResult Problem(int status, string error, string message) =>
        Results.Json(new { Error = error, Message = message }, statusCode: status);

    private static bool SameSecret(string expected, string actual) => CryptographicOperations.FixedTimeEquals(
        SHA256.HashData(Encoding.UTF8.GetBytes(expected)), SHA256.HashData(Encoding.UTF8.GetBytes(actual)));
}
