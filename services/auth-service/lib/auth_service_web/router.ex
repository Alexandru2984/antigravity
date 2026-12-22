defmodule AuthServiceWeb.Router do
  use AuthServiceWeb, :router

  # CORS is decided at the API gateway, the only way to reach this service.
  pipeline :api do
    plug(:accepts, ["json"])
  end

  pipeline :authenticated do
    plug(AuthServiceWeb.Plugs.RequireUser)
  end

  pipeline :admin do
    plug(AuthServiceWeb.Plugs.RequireRole, "admin")
  end

  scope "/health", AuthServiceWeb do
    pipe_through(:api)
    get("/", HealthController, :index)
    get("/ready", HealthController, :ready)
  end

  scope "/auth", AuthServiceWeb do
    pipe_through(:api)

    post("/register", AuthController, :register)
    post("/login", AuthController, :login)
    post("/refresh", AuthController, :refresh)
    post("/logout", AuthController, :logout)
  end

  scope "/auth", AuthServiceWeb do
    pipe_through([:api, :authenticated])

    get("/me", AccountController, :show)
    delete("/me", AccountController, :delete)
    put("/password", AccountController, :update_password)
    get("/sessions", SessionController, :index)
    delete("/sessions", SessionController, :delete_others)
    delete("/sessions/:id", SessionController, :delete)
  end

  scope "/auth/admin", AuthServiceWeb do
    pipe_through([:api, :authenticated, :admin])

    get("/users", AdminController, :index)
    put("/users/:id/status", AdminController, :update_status)
  end
end
