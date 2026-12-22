defmodule NotificationServiceWeb.UserSocket do
  use Phoenix.Socket

  alias NotificationService.AccessToken

  channel("notifications:*", NotificationServiceWeb.NotificationChannel)

  @impl true
  def connect(_params, socket, %{auth_token: token}) do
    with {:ok, user_id, expires_at} <- AccessToken.verify(token) do
      {:ok, assign(socket, user_id: user_id, expires_at: expires_at)}
    end
  end

  def connect(_params, _socket, _connect_info), do: :error

  @impl true
  def id(socket), do: "user_socket:#{socket.assigns.user_id}"
end
