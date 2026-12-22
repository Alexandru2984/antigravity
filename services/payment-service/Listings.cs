using System.Net;

namespace PaymentService;

/// <summary>What listing-service says a buyer would pay. Amounts are in the smallest currency unit.</summary>
public record Deal(Guid SellerId, string Title, long Amount, string Currency, bool Available);

public class Listings(HttpClient http)
{
    public async Task<Deal?> FindDeal(string listingId, Guid buyerId, CancellationToken cancel)
    {
        using var response = await http.GetAsync($"internal/listings/{listingId}/deal?buyer={buyerId}", cancel);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }

        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Deal>(Json.Options, cancel);
    }
}
