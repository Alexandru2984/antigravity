import Config

config :chat_service,
  ecto_repos: [ChatService.Repo],
  kafka?: true,
  listing_service_url: "http://localhost:4002"

config :chat_service, ChatService.Repo,
  url: "postgresql://polymarket:polymarket_dev@localhost:5432/polymarket_chat",
  pool_size: 10

config :chat_service, ChatServiceWeb.Endpoint,
  adapter: Phoenix.Endpoint.Cowboy2Adapter,
  http: [ip: {0, 0, 0, 0}, port: 4011],
  pubsub_server: ChatService.PubSub,
  render_errors: [formats: [json: ChatServiceWeb.ErrorJSON], layout: false]

config :phoenix, :json_library, Jason

# The WebSocket carries the access token; keep it out of the logs.
config :phoenix, :filter_parameters, ["token", "body"]

config :logger, :console,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

for config <- ["#{config_env()}.exs"], File.exists?(Path.join(__DIR__, config)) do
  import_config config
end
