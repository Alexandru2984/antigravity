defmodule NotificationServiceWeb.NotificationChannel do
  @moduledoc "Pushes a user's own notifications as they arrive."
  use Phoenix.Channel

  @impl true
  def join("notifications:" <> user_id, _params, %{assigns: %{user_id: user_id}} = socket) do
    # Clients reconnect with a fresh token; those that cannot get one stay out.
    lifetime = socket.assigns.expires_at * 1000 - System.system_time(:millisecond)
    message = %Phoenix.Socket.Broadcast{event: "disconnect"}
    Process.send_after(socket.transport_pid, message, max(lifetime, 0))

    {:ok, socket}
  end

  def join(_topic, _params, _socket), do: {:error, %{reason: "unauthorized"}}

  @impl true
  def handle_in(_event, _payload, socket), do: {:noreply, socket}
end
