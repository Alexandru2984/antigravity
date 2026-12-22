defmodule ChatServiceWeb.HealthController do
  use Phoenix.Controller, formats: [:json]

  alias Ecto.Adapters.SQL

  def live(conn, _params), do: json(conn, %{status: "ok", service: "chat-service"})

  def ready(conn, _params) do
    case SQL.query(ChatService.Repo, "SELECT 1", [], timeout: 2_000) do
      {:ok, _} -> json(conn, %{status: "ok"})
      {:error, _} -> conn |> put_status(503) |> json(%{status: "unavailable"})
    end
  end
end
