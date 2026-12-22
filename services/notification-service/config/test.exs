import Config

config :notification_service, kafka?: false

config :notification_service, NotificationServiceWeb.Endpoint,
  server: true,
  http: [ip: {127, 0, 0, 1}, port: 0],
  check_origin: ["https://market.example"],
  secret_key_base: String.duplicate("test-secret-key-base", 4)

config :logger, level: :warning
