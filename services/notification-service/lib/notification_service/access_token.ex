defmodule NotificationService.AccessToken do
  @moduledoc "Verifies the RS256 access tokens issued by auth-service."

  @issuer "polymarket"

  @doc "Returns the user id and the expiry (Unix seconds) of a valid token."
  def verify(token) when is_binary(token) do
    with [header, payload, signature] <- String.split(token, "."),
         {:ok, %{"alg" => "RS256"}} <- decode(header),
         {:ok, signature} <- Base.url_decode64(signature, padding: false),
         true <- :public_key.verify("#{header}.#{payload}", :sha256, signature, public_key()),
         {:ok, %{"iss" => @issuer, "typ" => "access", "sub" => sub, "exp" => exp}} <-
           decode(payload),
         {:ok, user_id} <- NotificationService.UserId.cast(sub),
         true <- is_integer(exp) and exp > System.system_time(:second) do
      {:ok, user_id, exp}
    else
      _ -> :error
    end
  end

  def verify(_token), do: :error

  defp decode(segment) do
    with {:ok, json} <- Base.url_decode64(segment, padding: false), do: Jason.decode(json)
  end

  defp public_key do
    [entry | _] =
      :notification_service
      |> Application.fetch_env!(:jwt_public_key)
      |> String.replace("\\n", "\n")
      |> :public_key.pem_decode()

    :public_key.pem_entry_decode(entry)
  end
end
