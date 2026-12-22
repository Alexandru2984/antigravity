namespace PaymentService;

public record StripeSettings(string SecretKey, string WebhookSecret);

/// <param name="Stripe">Null when no keys are configured: online payments are then switched off.</param>
public record Settings(
    string Database,
    string KafkaBrokers,
    string InternalToken,
    string FrontendUrl,
    Uri ListingService,
    StripeSettings? Stripe)
{
    public static Settings From(IConfiguration config)
    {
        string Required(string key) => config[key] is { } value && !string.IsNullOrWhiteSpace(value)
            ? value
            : throw new InvalidOperationException($"{key} is required");

        var stripe = string.IsNullOrWhiteSpace(config["Stripe:SecretKey"])
            ? null
            : new StripeSettings(Required("Stripe:SecretKey"), Required("Stripe:WebhookSecret"));

        return new Settings(
            Required("DATABASE_URL"),
            Required("Kafka:BootstrapServers"),
            Required("INTERNAL_SERVICE_TOKEN"),
            Required("FRONTEND_URL").TrimEnd('/'),
            new Uri(config["LISTING_SERVICE_URL"] ?? "http://localhost:4002"),
            stripe);
    }
}
