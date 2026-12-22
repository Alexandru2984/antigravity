defmodule ChatServiceWeb.ConversationChannel do
  @moduledoc """
  Live updates for one conversation: `new_message`, `read` and `typing`.
  Messages are sent through the HTTP API.
  """
  use Phoenix.Channel

  @typing_interval_ms 1_000

  @impl true
  def join("conversation:" <> id, _params, socket) do
    case ChatService.Chat.get(socket.assigns.user_id, id) do
      {:ok, _conversation} ->
        disconnect_on_expiry(socket)
        {:ok, socket}

      {:error, _} ->
        {:error, %{reason: "not_found"}}
    end
  end

  # Clients reconnect with a fresh token; those that cannot get one stay out.
  defp disconnect_on_expiry(socket) do
    lifetime = socket.assigns.expires_at * 1000 - System.system_time(:millisecond)
    message = %Phoenix.Socket.Broadcast{event: "disconnect"}
    Process.send_after(socket.transport_pid, message, max(lifetime, 0))
  end

  @impl true
  def handle_in("typing", _payload, socket) do
    now = System.monotonic_time(:millisecond)
    last = socket.assigns[:typed_at]

    if last == nil or now - last >= @typing_interval_ms do
      broadcast_from!(socket, "typing", %{user_id: socket.assigns.user_id})
      {:noreply, assign(socket, :typed_at, now)}
    else
      {:noreply, socket}
    end
  end

  def handle_in(_event, _payload, socket), do: {:noreply, socket}
end
