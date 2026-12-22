defmodule NotificationServiceWeb.HandshakeTest do
  @moduledoc "Opens sockets over TCP: the token has to survive the real transport."
  use NotificationServiceWeb.NotificationCase

  defp upgrade(token, origin \\ "https://market.example") do
    {:ok, {ip, port}} = @endpoint.server_info(:http)
    {:ok, tcp} = :gen_tcp.connect(ip, port, [:binary, active: false])
    encoded = Base.encode64(token, padding: false)

    :ok =
      :gen_tcp.send(tcp, [
        "GET /socket/websocket?vsn=2.0.0 HTTP/1.1\r\nhost: localhost\r\n",
        "connection: Upgrade\r\nupgrade: websocket\r\norigin: #{origin}\r\n",
        "sec-websocket-version: 13\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n",
        "sec-websocket-protocol: phoenix, base64url.bearer.phx.#{encoded}\r\n\r\n"
      ])

    {:ok, "HTTP/1.1 " <> <<status::binary-3, _::binary>>} = :gen_tcp.recv(tcp, 0, 2_000)
    :gen_tcp.close(tcp)
    status
  end

  test "browsers get in with a valid token from our origin only", ctx do
    token = jwt(ctx.private_key, %{"sub" => ctx.user})

    assert upgrade(token) == "101"
    assert upgrade(token, "https://evil.example") == "403"
    assert upgrade("forged") == "403"
  end
end
