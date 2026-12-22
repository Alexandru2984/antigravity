defmodule NotificationServiceWeb.RequireUser do
  @moduledoc """
  Trusts the identity set by the gateway, which proves itself with the shared
  x-internal-service-token.
  """
  @behaviour Plug
  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    with [token] <- get_req_header(conn, "x-internal-service-token"),
         true <- Plug.Crypto.secure_compare(token, expected_token()),
         [user_id] <- get_req_header(conn, "x-user-id"),
         {:ok, user_id} <- NotificationService.UserId.cast(user_id) do
      assign(conn, :user_id, user_id)
    else
      _ ->
        conn
        |> put_status(:unauthorized)
        |> Phoenix.Controller.json(%{error: "unauthorized", message: "Authentication required"})
        |> halt()
    end
  end

  defp expected_token do
    case Application.fetch_env!(:notification_service, :internal_service_token) do
      token when is_binary(token) and token != "" -> token
    end
  end
end
