import Config

config :notification_service,
  kafka?: true,
  redis_url: "redis://localhost:6379"

config :notification_service, NotificationServiceWeb.Endpoint,
  adapter: Phoenix.Endpoint.Cowboy2Adapter,
  http: [ip: {0, 0, 0, 0}, port: 4005],
  pubsub_server: NotificationService.PubSub,
  render_errors: [formats: [json: NotificationServiceWeb.ErrorJSON], layout: false]

config :phoenix, :json_library, Jason

config :logger, :console,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

for config <- ["#{config_env()}.exs"], File.exists?(Path.join(__DIR__, config)) do
  import_config config
end
