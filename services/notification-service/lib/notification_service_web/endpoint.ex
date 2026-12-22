defmodule NotificationServiceWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :notification_service

  # The access token travels in a WebSocket subprotocol header (auth_token), not
  # in the URL, where proxies would log it.
  socket("/socket", NotificationServiceWeb.UserSocket,
    websocket: [timeout: 45_000, max_frame_size: 8_192],
    longpoll: false,
    auth_token: true
  )

  plug(Plug.RequestId)

  plug(Plug.Parsers,
    parsers: [:json],
    pass: ["*/*"],
    length: 64_000,
    json_decoder: Phoenix.json_library()
  )

  plug(NotificationServiceWeb.Router)
end
