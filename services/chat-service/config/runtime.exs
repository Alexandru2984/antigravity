import Config

if port = System.get_env("PORT") do
  config :chat_service, ChatServiceWeb.Endpoint,
    http: [ip: {0, 0, 0, 0}, port: String.to_integer(port)]
end

if url = System.get_env("LISTING_SERVICE_URL") do
  config :chat_service, listing_service_url: url
end

if config_env() == :prod do
  config :chat_service, ChatService.Repo,
    url: System.fetch_env!("DATABASE_URL"),
    pool_size: String.to_integer(System.get_env("POOL_SIZE", "10"))

  config :chat_service, ChatServiceWeb.Endpoint,
    secret_key_base: System.fetch_env!("SECRET_KEY_BASE"),
    check_origin: [System.fetch_env!("FRONTEND_URL")]

  config :chat_service,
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
