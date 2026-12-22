defmodule AuthServiceWeb.ConnCase do
  @moduledoc "HTTP tests against a real database and Redis."
  use ExUnit.CaseTemplate

  alias Ecto.Adapters.SQL.Sandbox

  using do
    quote do
      import Plug.Conn
      import Phoenix.ConnTest
      import AuthServiceWeb.ConnCase

      @endpoint AuthServiceWeb.Endpoint
    end
  end

  setup do
    owner = Sandbox.start_owner!(AuthService.Repo, shared: true)
    on_exit(fn -> Sandbox.stop_owner(owner) end)
    {:ok, conn: Phoenix.ConnTest.build_conn()}
  end

  def unique_email,
    do: "user-#{System.unique_integer([:positive])}-#{:rand.uniform(1_000_000)}@example.com"
end
