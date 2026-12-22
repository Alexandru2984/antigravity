import Config

config :chat_service, kafka?: false

config :chat_service, ChatService.Repo,
  url:
    System.get_env("DATABASE_URL") ||
      "postgresql://polymarket:polymarket_test@localhost:5432/polymarket_chat",
  pool: Ecto.Adapters.SQL.Sandbox,
  pool_size: 5

config :chat_service, ChatServiceWeb.Endpoint,
  server: true,
  http: [ip: {127, 0, 0, 1}, port: 0],
  check_origin: ["https://market.example"],
  secret_key_base: String.duplicate("test-secret-key-base", 4)

config :logger, level: :warning
