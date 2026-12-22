defmodule ChatServiceWeb.Router do
  use Phoenix.Router

  pipeline :api do
    plug(:accepts, ["json"])
  end

  pipeline :user do
    plug(ChatServiceWeb.RequireUser)
  end

  scope "/", ChatServiceWeb do
    pipe_through(:api)

    get("/health", HealthController, :live)
    get("/health/ready", HealthController, :ready)
  end

  scope "/conversations", ChatServiceWeb do
    pipe_through([:api, :user])

    get("/", ConversationController, :index)
    post("/", ConversationController, :create)
    get("/unread", ConversationController, :unread)
    get("/:id", ConversationController, :show)
    get("/:id/messages", ConversationController, :messages)
    post("/:id/messages", ConversationController, :reply)
    post("/:id/read", ConversationController, :read)
    put("/:id/block", ConversationController, :block)
    delete("/:id/block", ConversationController, :unblock)
  end
end
