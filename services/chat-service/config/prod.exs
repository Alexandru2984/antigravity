import Config

config :chat_service, ChatServiceWeb.Endpoint, server: true

# Ecto logs query parameters (message bodies) at debug level.
config :logger, level: :info
