defmodule AuthServiceWeb.Plugs.RequireRole do
  @moduledoc "Requires a role, read from the database rather than from the token."
  @behaviour Plug

  import Plug.Conn

  @impl true
  def init(role) when is_binary(role), do: role

  @impl true
  def call(conn, role) do
    if role in conn.assigns.current_user.roles do
      conn
    else
      conn
      |> put_status(:forbidden)
      |> Phoenix.Controller.json(%{error: "forbidden", message: "Insufficient permissions"})
      |> halt()
    end
  end
end
