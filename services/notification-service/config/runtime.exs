import Config

if port = System.get_env("PORT") do
  config :notification_service, NotificationServiceWeb.Endpoint,
    http: [ip: {0, 0, 0, 0}, port: String.to_integer(port)]
end

if url = System.get_env("REDIS_URL") do
  config :notification_service, redis_url: url
end

if config_env() == :prod do
  config :notification_service, NotificationServiceWeb.Endpoint,
    secret_key_base: System.fetch_env!("SECRET_KEY_BASE"),
    check_origin: [System.fetch_env!("FRONTEND_URL")]

  config :notification_service,
    internal_service_token: System.fetch_env!("INTERNAL_SERVICE_TOKEN"),
    jwt_public_key: System.fetch_env!("JWT_PUBLIC_KEY"),
    kafka_brokers:
      "KAFKA_BROKERS"
      |> System.fetch_env!()
      |> String.split(",", trim: true)
      |> Enum.map(fn broker ->
        [host, port] = String.split(broker, ":", parts: 2)
        {String.to_charlist(host), String.to_integer(port)}
      end)
end
