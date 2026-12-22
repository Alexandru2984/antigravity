defmodule ChatService.Listings do
  @moduledoc "Looks up listings, so that the seller is never taken from the client."
  require Logger

  @timeout 5_000

  def fetch(listing_id) do
    if is_binary(listing_id) and listing_id =~ ~r/\A[0-9a-f]{24}\z/ do
      request(listing_id)
    else
      {:error, :not_found}
    end
  end

  defp request(listing_id) do
    url =
      Application.fetch_env!(:chat_service, :listing_service_url) <> "/listings/" <> listing_id

    http_options = [timeout: @timeout, connect_timeout: @timeout, autoredirect: false]

    case :httpc.request(:get, {String.to_charlist(url), []}, http_options, body_format: :binary) do
      {:ok, {{_, 200, _}, _headers, body}} ->
        parse(Jason.decode!(body))

      {:ok, {{_, 404, _}, _headers, _body}} ->
        {:error, :not_found}

      failure ->
        Logger.error("listing-service lookup failed: #{summary(failure)}")
        {:error, :unavailable}
    end
  end

  defp parse(%{"id" => id, "seller_id" => seller_id, "title" => title} = listing) do
    {:ok,
     %{
       id: id,
       seller_id: seller_id,
       title: title,
       image: get_in(listing, ["images", Access.at(0), "thumbnail"]),
       active?: listing["status"] == "active"
     }}
  end

  defp summary({:ok, {{_, status, _}, _headers, _body}}), do: "HTTP #{status}"
  defp summary({:error, reason}), do: inspect(reason)
end
