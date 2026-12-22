defmodule NotificationServiceWeb.NotificationCase do
  @moduledoc "HTTP and channel tests against a real Redis."
  use ExUnit.CaseTemplate

  @endpoint NotificationServiceWeb.Endpoint
  @token "test-internal-token"

  using do
    quote do
      import Plug.Conn, except: [push: 3]
      import Phoenix.ConnTest
      import Phoenix.ChannelTest
      import NotificationServiceWeb.NotificationCase

      @endpoint NotificationServiceWeb.Endpoint
    end
  end

  setup_all do
    key = :public_key.generate_key({:rsa, 2048, 65_537})
    public = {:RSAPublicKey, elem(key, 2), elem(key, 3)}

    pem =
      :public_key.pem_encode([:public_key.pem_entry_encode(:SubjectPublicKeyInfo, public)])

    Application.put_env(:notification_service, :jwt_public_key, pem)
    Application.put_env(:notification_service, :internal_service_token, @token)
    {:ok, private_key: key}
  end

  setup do
    user = uuid()
    on_exit(fn -> NotificationService.Inbox.clear(user) end)
    {:ok, user: user}
  end

  def uuid do
    <<a::binary-8, b::binary-4, c::binary-4, d::binary-4, e::binary-12>> =
      16 |> :crypto.strong_rand_bytes() |> Base.encode16(case: :lower)

    Enum.join([a, b, c, d, e], "-")
  end

  def as(user_id) do
    Phoenix.ConnTest.build_conn()
    |> Plug.Conn.put_req_header("x-internal-service-token", @token)
    |> Plug.Conn.put_req_header("x-user-id", user_id)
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

    Phoenix.ChannelTest.connect(NotificationServiceWeb.UserSocket, %{},
      connect_info: %{auth_token: token}
    )
  end
end
