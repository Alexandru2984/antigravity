import Config

config :auth_service, AuthService.Repo,
  url: System.get_env("DATABASE_URL"),
  pool_size: 10

# Ecto logs query parameters (addresses, password hashes) at debug level.
config :logger, level: :info
