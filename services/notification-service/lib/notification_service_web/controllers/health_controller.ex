defmodule NotificationServiceWeb.HealthController do
  use Phoenix.Controller, formats: [:json]

  def live(conn, _params), do: json(conn, %{status: "ok", service: "notification-service"})

  def ready(conn, _params) do
    case Redix.command(NotificationService.Redis, ["PING"], timeout: 2_000) do
      {:ok, _} -> json(conn, %{status: "ok"})
      {:error, _} -> conn |> put_status(503) |> json(%{status: "unavailable"})
    end
  end
end
