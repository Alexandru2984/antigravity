using Npgsql;

namespace PaymentService;

public record Transaction(
    Guid Id,
    Guid BuyerId,
    Guid SellerId,
    string ListingId,
    string ListingTitle,
    long Amount,
    string Currency,
    string Status,
    DateTime CreatedAt);

/// <summary>The transactions table, created by infra/db/postgres/init.sql.</summary>
public class Transactions(NpgsqlDataSource database)
{
    private const string Columns =
        "id, user_id, seller_id, listing_id, listing_title, amount_cents, currency, status::text, created_at";

    // Sellers see a payment once it went through; buyers see everything they started.
    private const string VisibleTo =
        "(user_id = $1 OR (seller_id = $1 AND status IN ('succeeded', 'refunded')))";

    public async Task Add(Transaction tx, CancellationToken cancel)
    {
        await using var insert = database.CreateCommand(
            "INSERT INTO transactions (id, user_id, seller_id, listing_id, listing_title, amount_cents, currency) " +
            "VALUES ($1, $2, $3, $4, $5, $6, $7)");
        foreach (var value in new object[]
                 { tx.Id, tx.BuyerId, tx.SellerId, tx.ListingId, tx.ListingTitle, tx.Amount, tx.Currency })
        {
            insert.Parameters.Add(new NpgsqlParameter { Value = value });
        }

        await insert.ExecuteNonQueryAsync(cancel);
    }

    public async Task<Transaction?> Find(Guid id, Guid userId, CancellationToken cancel)
    {
        await using var query = database.CreateCommand(
            $"SELECT {Columns} FROM transactions WHERE {VisibleTo} AND id = $2");
        query.Parameters.Add(new NpgsqlParameter { Value = userId });
        query.Parameters.Add(new NpgsqlParameter { Value = id });
        return (await Read(query, cancel)).SingleOrDefault();
    }

    public async Task<List<Transaction>> List(Guid userId, int limit, int offset, CancellationToken cancel)
    {
        await using var query = database.CreateCommand(
            $"SELECT {Columns} FROM transactions WHERE {VisibleTo} AND status <> 'failed' " +
            "ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3");
        query.Parameters.Add(new NpgsqlParameter { Value = userId });
        query.Parameters.Add(new NpgsqlParameter { Value = limit });
        query.Parameters.Add(new NpgsqlParameter { Value = offset });
        return await Read(query, cancel);
    }

    /// <summary>
    /// Locks a transaction while <paramref name="decide"/> picks its next status, so that
    /// webhooks delivered twice or at the same time are handled one after the other.
    /// Returns it as it was before and as it is now, or null if it does not exist.
    /// </summary>
    public async Task<(Transaction Before, Transaction After)?> Settle(
        Guid id, string? paymentIntentId, Func<Transaction, Task<string>> decide, CancellationToken cancel)
    {
        await using var connection = await database.OpenConnectionAsync(cancel);
        await using var work = await connection.BeginTransactionAsync(cancel);

        await using var select = new NpgsqlCommand(
            $"SELECT {Columns} FROM transactions WHERE id = $1 FOR UPDATE", connection, work);
        select.Parameters.Add(new NpgsqlParameter { Value = id });
        if ((await Read(select, cancel)).SingleOrDefault() is not { } before)
        {
            return null;
        }

        var status = await decide(before);
        if (status != before.Status)
        {
            await using var update = new NpgsqlCommand(
                "UPDATE transactions SET status = $2::payment_status, " +
                "stripe_pi_id = COALESCE($3, stripe_pi_id), updated_at = NOW() WHERE id = $1", connection, work);
            update.Parameters.Add(new NpgsqlParameter { Value = id });
            update.Parameters.Add(new NpgsqlParameter { Value = status });
            update.Parameters.Add(new NpgsqlParameter<string?> { TypedValue = paymentIntentId });
            await update.ExecuteNonQueryAsync(cancel);
        }

        await work.CommitAsync(cancel);
        return (before, before with { Status = status });
    }

    public async Task<Guid?> FindByPaymentIntent(string paymentIntentId, CancellationToken cancel)
    {
        await using var query = database.CreateCommand("SELECT id FROM transactions WHERE stripe_pi_id = $1");
        query.Parameters.Add(new NpgsqlParameter { Value = paymentIntentId });
        return (Guid?)await query.ExecuteScalarAsync(cancel);
    }

    public async Task Ping(CancellationToken cancel)
    {
        await using var query = database.CreateCommand("SELECT 1");
        await query.ExecuteNonQueryAsync(cancel);
    }

    private static async Task<List<Transaction>> Read(NpgsqlCommand query, CancellationToken cancel)
    {
        await using var row = await query.ExecuteReaderAsync(cancel);
        var found = new List<Transaction>();
        while (await row.ReadAsync(cancel))
        {
            found.Add(new Transaction(
                row.GetGuid(0), row.GetGuid(1), row.GetGuid(2), row.GetString(3), row.GetString(4),
                row.GetInt64(5), row.GetString(6), row.GetString(7), row.GetDateTime(8)));
        }

        return found;
    }
}
