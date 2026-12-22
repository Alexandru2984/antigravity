defmodule NotificationServiceWeb.NotificationController do
  use Phoenix.Controller, formats: [:json]
  import Plug.Conn

  alias NotificationService.Inbox

  def index(conn, _params) do
    case Inbox.list(conn.assigns.user_id) do
      {:ok, inbox} -> json(conn, inbox)
      {:error, _} -> unavailable(conn)
    end
  end

  def read(conn, _params), do: done(conn, Inbox.mark_all_read(conn.assigns.user_id))

  def clear(conn, _params), do: done(conn, Inbox.clear(conn.assigns.user_id))

  defp done(conn, :ok), do: send_resp(conn, 204, "")
  defp done(conn, {:error, _}), do: unavailable(conn)

  defp unavailable(conn) do
    conn |> put_status(503) |> json(%{error: "unavailable", message: "Try again shortly"})
  end
end
