using System.Net.Http.Json;
using Xunit;

namespace PaymentService.Tests;

public class PaymentTests : IAsyncLifetime
{
    private readonly Shop _shop = new();
    private readonly Guid _buyer = Guid.NewGuid();
    private readonly string _listing = Convert.ToHexStringLower(Guid.NewGuid().ToByteArray()[..12]);

    public Task InitializeAsync() => _shop.InitializeAsync();

    public Task DisposeAsync() => ((IAsyncLifetime)_shop).DisposeAsync();

    private async Task<string> Status(string transaction, Guid? user = null) =>
        (await _shop.Call(user ?? _buyer, HttpMethod.Get, $"/payments/{transaction}")).Body.GetProperty("status").GetString()!;

    [Fact]
    public async Task ThePriceComesFromTheListingAndNotFromTheClient()
    {
        string? asked = null;
        _shop.Listing = (request, path) =>
        {
            asked = path + " " + request.Headers.GetValues("X-Internal-Service-Token").Single();
            return _shop.Deal();
        };
        var (status, body) = await _shop.Call(
            _buyer, HttpMethod.Post, "/payments/checkout", new { listing_id = _listing, amount = 1, currency = "EUR" });

        Assert.Equal(201, status);
        Assert.Equal("https://checkout.stripe.test/cs_1", body.GetProperty("url").GetString());
        Assert.Equal($"/internal/listings/{_listing}/deal?buyer={_buyer} internal", asked);
        var (_, form, key) = Assert.Single(_shop.StripeCalls);
        var id = form["client_reference_id"];
        Assert.Equal("12345", form["line_items[0][price_data][unit_amount]"]);
        Assert.Equal("ron", form["line_items[0][price_data][currency]"]);
        Assert.Equal("Bicicletă & cască", form["line_items[0][price_data][product_data][name]"]);
        Assert.Equal($"https://shop.test/plati/{id}", form["success_url"]);
        Assert.Equal($"checkout-{id}", key);
        Assert.Equal("pending", await Status(id!));
    }

    [Fact]
    public async Task APaidSessionCompletesOnceEvenWhenDeliveredManyTimes()
    {
        var id = await _shop.Checkout(_buyer, _listing);
        Assert.Equal(200, (await _shop.Session("completed", id, "pi_1", paid: "unpaid")).Status);
        Assert.Equal("pending", await Status(id));

        // After the first delivery the listing is sold, which must not look like a lost race.
        var asked = 0;
        _shop.Listing = (_, _) => _shop.Deal(available: Interlocked.Increment(ref asked) == 1);
        var replies = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => _shop.Session("completed", id, "pi_1")));

        Assert.All(replies, reply => Assert.Equal(200, reply.Status));
        Assert.Equal("succeeded", await Status(id));
        Assert.DoesNotContain(_shop.StripeCalls, call => call.Path.EndsWith("refunds"));
        Assert.Equal(["payment.completed", "payment_confirmed", "payment_received"], _shop.Events.Types(id).Distinct());
        var paid = _shop.Events.About(id)[0];
        Assert.Equal(_listing, paid.GetProperty("listing_id").GetString());
        Assert.Equal(_buyer, paid.GetProperty("buyer_id").GetGuid());
        Assert.Equal(12_345, paid.GetProperty("amount").GetInt64());
    }

    [Fact]
    public async Task TwoBuyersCannotBothBuyTheSameListing()
    {
        var other = Guid.NewGuid();
        var ids = new[] { await _shop.Checkout(_buyer, _listing), await _shop.Checkout(other, _listing) };
        var replies = await Task.WhenAll(ids.Select((id, i) => _shop.Session("completed", id, $"pi_{i}")));
        Assert.All(replies, reply => Assert.Equal(200, reply.Status));

        var statuses = new[] { await Status(ids[0]), await Status(ids[1], other) };
        Assert.Equal(["refunded", "succeeded"], statuses.Order());
        var loser = Array.IndexOf(statuses, "refunded");
        var refund = Assert.Single(_shop.StripeCalls, call => call.Path.EndsWith("refunds"));
        Assert.Equal($"pi_{loser}", refund.Form["payment_intent"]);
        Assert.Equal($"refund-{ids[loser]}", refund.Key);
        Assert.Equal(["payment_refunded"], _shop.Events.Types(ids[loser]));
    }

    [Fact]
    public async Task ListingsThatWereSoldOrDeletedMeanwhileAreRefunded()
    {
        var first = await _shop.Checkout(_buyer, _listing);
        var second = await _shop.Checkout(_buyer, new string('b', 24));
        _shop.Listing = (_, _) => _shop.Deal(available: false);
        await _shop.Session("completed", first, "pi_1");
        _shop.Listing = (_, _) => Shop.Reply(404, "{}");
        await _shop.Session("async_payment_succeeded", second, "pi_2");

        Assert.Equal("refunded", await Status(first));
        Assert.Equal("refunded", await Status(second));
    }

    [Fact]
    public async Task FailuresAreRetriedByStripeWithoutLosingThePayment()
    {
        var id = await _shop.Checkout(_buyer, _listing);
        _shop.Listing = (_, _) => Shop.Reply(500, "{}");
        Assert.Equal(500, (await _shop.Session("completed", id, "pi_1")).Status);
        Assert.Equal("pending", await Status(id));

        _shop.Listing = null;
        _shop.Events.Broken = true;
        Assert.Equal(500, (await _shop.Session("completed", id, "pi_1")).Status);

        _shop.Events.Broken = false;
        Assert.Equal(200, (await _shop.Session("completed", id, "pi_1")).Status);
        Assert.Equal(["payment.completed", "payment_confirmed", "payment_received"], _shop.Events.Types(id));
    }

    [Fact]
    public async Task ExpiredSessionsFailAndRefundsFromTheDashboardAreRecorded()
    {
        var id = await _shop.Checkout(_buyer, _listing);
        await _shop.Session("expired", id, "pi_1", paid: "unpaid");
        Assert.Equal("failed", await Status(id));

        id = await _shop.Checkout(_buyer, _listing);
        await _shop.Session("completed", id, "pi_2");
        await _shop.Session("expired", id, "pi_2", paid: "unpaid");
        Assert.Equal("succeeded", await Status(id));
        await _shop.Webhook("charge.refunded", new { id = "ch_1", @object = "charge", refunded = false, payment_intent = "pi_2" });
        Assert.Equal("succeeded", await Status(id));
        await _shop.Webhook("charge.refunded", new { id = "ch_1", @object = "charge", refunded = true, payment_intent = "pi_2" });
        Assert.Equal("refunded", await Status(id));
    }

    [Fact]
    public async Task ForgedOrReplayedWebhooksAreRefused()
    {
        var id = await _shop.Checkout(_buyer, _listing);
        var session = new { id = "cs_1", @object = "checkout.session", client_reference_id = id, payment_intent = "pi_1", payment_status = "paid" };
        Assert.Equal(400, (await _shop.Webhook("checkout.session.completed", session, secret: "whsec_guess")).Status);
        Assert.Equal(400, (await _shop.Webhook("checkout.session.completed", session, age: 3600)).Status);
        foreach (var signature in new[] { null, "", "nonsense", "t=x,v1=y" })
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/payments/webhook") { Content = JsonContent.Create(session) };
            request.Headers.TryAddWithoutValidation("Stripe-Signature", signature);
            using var response = await _shop.CreateClient().SendAsync(request);
            Assert.Equal(400, (int)response.StatusCode);
        }

        Assert.Equal("pending", await Status(id));

        Assert.Equal(200, (await _shop.Session("completed", Guid.NewGuid().ToString(), "pi_9")).Status);
        Assert.Equal(200, (await _shop.Session("completed", "not ours", "pi_9")).Status);
    }

    [Fact]
    public async Task PaymentsArePrivate()
    {
        var id = await _shop.Checkout(_buyer, _listing);
        Assert.Equal(404, (await _shop.Call(Guid.NewGuid(), HttpMethod.Get, $"/payments/{id}")).Status);
        Assert.Equal(404, (await _shop.Call(_shop.Seller, HttpMethod.Get, $"/payments/{id}")).Status);
        await _shop.Session("completed", id, "pi_1");
        Assert.Equal("succeeded", await Status(id, _shop.Seller));

        var sales = (await _shop.Call(_shop.Seller, HttpMethod.Get, "/payments")).Body.GetProperty("data");
        Assert.Equal("seller", Assert.Single(sales.EnumerateArray()).GetProperty("role").GetString());
        var none = (await _shop.Call(Guid.NewGuid(), HttpMethod.Get, "/payments?page=-3")).Body;
        Assert.Empty(none.GetProperty("data").EnumerateArray());

        Assert.Equal(401, (await _shop.Call(null, HttpMethod.Get, "/payments")).Status);
        Assert.Equal(401, (await _shop.Call(_buyer, HttpMethod.Get, "/payments", token: "guess")).Status);
    }

    [Fact]
    public async Task CheckoutRefusesWhatCannotBeBought()
    {
        Task<(int Status, System.Text.Json.JsonElement Body)> Buy(object? listing, Guid? buyer = null) =>
            _shop.Call(buyer ?? _buyer, HttpMethod.Post, "/payments/checkout", new { listing_id = listing });

        Assert.Equal(403, (await Buy(_listing, _shop.Seller)).Status);
        Assert.Equal(404, (await Buy("../../offers")).Status);
        Assert.Equal(404, (await Buy(null)).Status);
        Assert.Equal(400, (await Buy(5)).Status);
        _shop.Listing = (_, _) => _shop.Deal(available: false);
        Assert.Equal(409, (await Buy(_listing)).Status);
        _shop.Listing = (_, _) => Shop.Reply(404, "{}");
        Assert.Equal(404, (await Buy(_listing)).Status);
        Assert.Empty(_shop.StripeCalls);

        _shop.Listing = null;
        _shop.Stripe = _ => Shop.Reply(400, """{"error":{"type":"invalid_request_error","code":"amount_too_small","message":"secret detail"}}""");
        var (status, body) = await Buy(_listing);
        Assert.Equal(422, status);
        Assert.DoesNotContain("secret", body.ToString());
        _shop.Stripe = _ => Shop.Reply(401, """{"error":{"type":"invalid_request_error","message":"Invalid API key sk_test_x"}}""");
        (status, body) = await Buy(_listing);
        Assert.Equal(502, status);
        Assert.DoesNotContain("sk_test", body.ToString());
        Assert.Empty((await _shop.Call(_buyer, HttpMethod.Get, "/payments")).Body.GetProperty("data").EnumerateArray());
    }
}

public class WithoutStripeTests
{
    [Fact]
    public async Task TheServiceRunsButSaysThatPaymentsAreOff()
    {
        var shop = new Shop { StripeConfigured = false };
        await shop.InitializeAsync();
        try
        {
            Assert.False((await shop.Call(null, HttpMethod.Get, "/payments/config")).Body.GetProperty("enabled").GetBoolean());
            Assert.Equal(503, (await shop.Call(Guid.NewGuid(), HttpMethod.Post, "/payments/checkout", new { listing_id = "x" })).Status);
            Assert.Equal(503, (await shop.Webhook("checkout.session.completed", new { })).Status);
            Assert.Equal(200, (await shop.Call(null, HttpMethod.Get, "/health/ready")).Status);
        }
        finally
        {
            await ((IAsyncLifetime)shop).DisposeAsync();
        }
    }
}
