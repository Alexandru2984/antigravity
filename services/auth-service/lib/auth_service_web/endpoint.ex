defmodule AuthServiceWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :auth_service

  plug(Plug.RequestId)
  plug(Plug.Telemetry, event_prefix: [:phoenix, :endpoint])

  plug(Plug.Parsers,
    parsers: [:json],
    pass: ["*/*"],
    length: 64_000,
    json_decoder: Phoenix.json_library()
  )

  plug(Plug.Head)
  plug(AuthServiceWeb.Router)
end
