defmodule AuthServiceWeb.Plugs.RequireUser do
  @moduledoc "Loads the account behind a valid access token, or answers 401."
  @behaviour Plug

  import Plug.Conn

  alias AuthService.Accounts.User
  alias AuthService.Guardian

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    with ["Bearer " <> token] <- get_req_header(conn, "authorization"),
         {:ok, %User{is_active: true} = user, claims} <-
           Guardian.resource_from_token(token, %{"typ" => "access"}) do
      conn
      |> assign(:current_user, user)
      |> assign(:session_id, claims["sid"])
    else
      _ ->
        conn
        |> put_status(:unauthorized)
        |> Phoenix.Controller.json(%{error: "unauthorized", message: "Invalid or expired token"})
        |> halt()
    end
  end
end
