defmodule NotificationServiceWeb.Router do
  use Phoenix.Router

  pipeline :api do
    plug(:accepts, ["json"])
  end

  pipeline :user do
    plug(NotificationServiceWeb.RequireUser)
  end

  scope "/", NotificationServiceWeb do
    pipe_through(:api)

    get("/health", HealthController, :live)
    get("/health/ready", HealthController, :ready)
  end

  scope "/notifications", NotificationServiceWeb do
    pipe_through([:api, :user])

    get("/", NotificationController, :index)
    delete("/", NotificationController, :clear)
    post("/read", NotificationController, :read)
  end
end
