using Npgsql;
using Stripe;
using Stripe.Checkout;

namespace PaymentService;

/// <summary>
/// Sells listings through Stripe Checkout. The price always comes from listing-service, card
/// details never reach this system, and only Stripe's signed webhook can complete a payment.
/// </summary>
public class Payments(
    Settings settings, IStripeClient stripe, Transactions transactions, Listings listings, IEvents events,
    ILogger<Payments> log)
{
    public async Task<string> Checkout(string listingId, Guid buyerId, Deal deal, CancellationToken cancel)
    {
        var tx = new Transaction(
            Guid.CreateVersion7(), buyerId, deal.SellerId, listingId, deal.Title, deal.Amount, deal.Currency,
            "pending", DateTime.UtcNow);
        await transactions.Add(tx, cancel);

        try
        {
            var session = await new SessionService(stripe).CreateAsync(
                new SessionCreateOptions
                {
                    Mode = "payment",
                    ClientReferenceId = tx.Id.ToString(),
                    SuccessUrl = $"{settings.FrontendUrl}/plati/{tx.Id}",
                    CancelUrl = $"{settings.FrontendUrl}/anunt/{listingId}",
                    ExpiresAt = DateTime.UtcNow.AddMinutes(31), // Stripe's minimum is 30
                    LineItems =
                    [
                        new SessionLineItemOptions
                        {
                            Quantity = 1,
                            PriceData = new SessionLineItemPriceDataOptions
                            {
                                Currency = deal.Currency.ToLowerInvariant(),
                                UnitAmount = deal.Amount,
                                ProductData = new SessionLineItemPriceDataProductDataOptions { Name = deal.Title },
                            },
                        },
                    ],
                },
                new RequestOptions { IdempotencyKey = $"checkout-{tx.Id}" },
                cancel);
            return session.Url;
        }
        catch (StripeException)
        {
            await transactions.Settle(tx.Id, null, _ => Task.FromResult("failed"), CancellationToken.None);
            throw;
        }
    }

    public async Task Handle(Event webhook, CancellationToken cancel)
    {
        switch (webhook.Type)
        {
            // A completed session can still wait for a slow payment method such as a bank transfer.
            case EventTypes.CheckoutSessionCompleted or EventTypes.CheckoutSessionAsyncPaymentSucceeded
                when webhook.Data.Object is Session { PaymentStatus: "paid" } session:
                await Paid(session, cancel);
                break;
            case EventTypes.CheckoutSessionExpired or EventTypes.CheckoutSessionAsyncPaymentFailed
                when webhook.Data.Object is Session session && Guid.TryParse(session.ClientReferenceId, out var id):
                await transactions.Settle(
                    id, null, tx => Task.FromResult(tx.Status == "pending" ? "failed" : tx.Status), cancel);
                break;
            case EventTypes.ChargeRefunded
                when webhook.Data.Object is Charge { Refunded: true, PaymentIntentId: { } intentId }:
                if (await transactions.FindByPaymentIntent(intentId, cancel) is { } refunded)
                {
                    await transactions.Settle(refunded, null, _ => Task.FromResult("refunded"), cancel);
                }

                break;
        }
    }

    private async Task Paid(Session session, CancellationToken cancel)
    {
        if (!Guid.TryParse(session.ClientReferenceId, out var id))
        {
            log.LogWarning("Ignored checkout session {Session}, which was not started here", session.Id);
            return;
        }

        (Transaction Before, Transaction After)? settled;
        try
        {
            settled = await transactions.Settle(id, session.PaymentIntentId, async tx =>
            {
                if (tx.Status is "succeeded" or "refunded")
                {
                    return tx.Status;
                }

                var deal = await listings.FindDeal(tx.ListingId, tx.BuyerId, cancel);
                return deal is { Available: true } ? "succeeded" : await Refund(session, tx, cancel);
            }, cancel);
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            // Somebody else paid for the same listing a moment earlier.
            settled = await transactions.Settle(
                id, session.PaymentIntentId, tx => Refund(session, tx, cancel), cancel);
        }

        if (settled is null)
        {
            log.LogError("Stripe reported a payment for the unknown transaction {Transaction}", id);
            return;
        }

        // Announced again if Stripe repeats the webhook, which it does when this fails.
        await Announce(settled.Value.After, cancel);
    }

    private async Task<string> Refund(Session session, Transaction tx, CancellationToken cancel)
    {
        log.LogWarning("Refunding {Transaction}: {Listing} is no longer for sale", tx.Id, tx.ListingId);
        await new RefundService(stripe).CreateAsync(
            new RefundCreateOptions { PaymentIntent = session.PaymentIntentId },
            new RequestOptions { IdempotencyKey = $"refund-{tx.Id}" },
            cancel);
        return "refunded";
    }

    private async Task Announce(Transaction tx, CancellationToken cancel)
    {
        Task Notify(Guid userId, string type) => events.Publish(
            "polymarket.notifications.send",
            userId.ToString(),
            new
            {
                UserId = userId,
                Type = type,
                Data = new { TransactionId = tx.Id, tx.ListingId, Title = tx.ListingTitle, tx.Amount, tx.Currency },
                Ts = DateTime.UtcNow,
            },
            cancel);

        if (tx.Status != "succeeded")
        {
            await Notify(tx.BuyerId, "payment_refunded");
            return;
        }

        await events.Publish(
            "polymarket.payments.completed",
            tx.ListingId,
            new
            {
                Event = "payment.completed",
                TransactionId = tx.Id,
                tx.ListingId,
                tx.BuyerId,
                tx.SellerId,
                tx.Amount,
                tx.Currency,
                Ts = DateTime.UtcNow,
            },
            cancel);
        await Notify(tx.BuyerId, "payment_confirmed");
        await Notify(tx.SellerId, "payment_received");
    }
}
