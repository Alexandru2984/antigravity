defmodule ChatServiceWeb.ChatCase do
  @moduledoc "HTTP and channel tests against a real database and a stand-in listing-service."
  use ExUnit.CaseTemplate

  alias Ecto.Adapters.SQL.Sandbox

  @endpoint ChatServiceWeb.Endpoint
  @token "test-internal-token"

  using do
    quote do
      import Plug.Conn, except: [push: 3]
      import Phoenix.ConnTest
      import Phoenix.ChannelTest
      import ChatServiceWeb.ChatCase

      @endpoint ChatServiceWeb.Endpoint
    end
  end

  setup_all do
    key = :public_key.generate_key({:rsa, 2048, 65_537})
    public = {:RSAPublicKey, elem(key, 2), elem(key, 3)}

    pem =
      :public_key.pem_encode([:public_key.pem_entry_encode(:SubjectPublicKeyInfo, public)])

    Application.put_env(:chat_service, :jwt_public_key, pem)
    Application.put_env(:chat_service, :internal_service_token, @token)

    {:ok, _} = Plug.Cowboy.http(ChatService.FakeListings, [], port: 0, ref: __MODULE__)
    port = :ranch.get_port(__MODULE__)
    Application.put_env(:chat_service, :listing_service_url, "http://127.0.0.1:#{port}")
    on_exit(fn -> Plug.Cowboy.shutdown(__MODULE__) end)

    {:ok, private_key: key}
  end

  setup do
    owner = Sandbox.start_owner!(ChatService.Repo, shared: true)
    on_exit(fn -> Sandbox.stop_owner(owner) end)
    {:ok, buyer: Ecto.UUID.generate(), seller: Ecto.UUID.generate()}
  end

  def as(user_id) do
    Phoenix.ConnTest.build_conn()
    |> Plug.Conn.put_req_header("x-internal-service-token", @token)
    |> Plug.Conn.put_req_header("x-user-id", user_id)
    |> Plug.Conn.put_req_header("content-type", "application/json")
  end

  def jwt(private_key, claims, header \\ %{"alg" => "RS256"}) do
    claims =
      Map.merge(
        %{
          "iss" => "polymarket",
          "typ" => "access",
          "exp" => System.system_time(:second) + 900
        },
        claims
      )

    input = "#{encode(header)}.#{encode(claims)}"
    signature = :public_key.sign(input, :sha256, private_key)
    "#{input}.#{Base.url_encode64(signature, padding: false)}"
  end

  defp encode(map), do: map |> Jason.encode!() |> Base.url_encode64(padding: false)

  def connect_socket(token) do
    require Phoenix.ChannelTest

    Phoenix.ChannelTest.connect(ChatServiceWeb.UserSocket, %{},
      connect_info: %{auth_token: token}
    )
  end
end

defmodule ChatService.FakeListings do
  @moduledoc "Serves the listings registered with `add/2`."
  @behaviour Plug
  import Plug.Conn

  def add(seller_id, attrs \\ %{}) do
    id = :crypto.strong_rand_bytes(12) |> Base.encode16(case: :lower)

    listing =
      Map.merge(
        %{
          "id" => id,
          "seller_id" => seller_id,
          "title" => "Bicicletă",
          "status" => "active",
          "images" => [%{"thumbnail" => "/api/v1/images/a_sm.webp"}]
        },
        attrs
      )

    :persistent_term.put({__MODULE__, id}, listing)
    id
  end

  @impl true
  def init(opts), do: opts

  @impl true
  def call(%{path_info: ["listings", id]} = conn, _opts) do
    case :persistent_term.get({__MODULE__, id}, nil) do
      nil -> send_resp(conn, 404, "{}")
      %{"broken" => true} -> send_resp(conn, 500, "{}")
      listing -> send_resp(conn, 200, Jason.encode!(listing))
    end
  end
end
