defmodule NotificationServiceWeb.NotificationTest do
  use NotificationServiceWeb.NotificationCase

  alias NotificationService.Kafka

  @send "polymarket.notifications.send"

  defp publish(user, type, n, data \\ %{}) do
    event = Jason.encode!(%{user_id: user, type: type, data: data})
    Kafka.handle_event(@send, event, "#{@send}-0-#{n}", 1_700_000_000_000 + n)
  end

  defp inbox(user), do: user |> as() |> get("/notifications") |> json_response(200)

  test "notifications are kept until read", %{user: user} do
    publish(user, "price_drop", 1, %{title: "Bicicletă"})
    publish(user, "offer_received", 2)

    assert %{"unread" => 2, "data" => [newest, oldest]} = inbox(user)
    assert newest["type"] == "offer_received"
    assert oldest["data"] == %{"title" => "Bicicletă"}
    assert oldest["created_at"] == "2023-11-14T22:13:20.001Z"

    assert user |> as() |> post("/notifications/read") |> response(204)
    assert %{"unread" => 0, "data" => [%{"read" => true}, %{"read" => true}]} = inbox(user)

    publish(user, "offer_accepted", 3)
    assert %{"unread" => 1, "data" => [%{"read" => false}, _, _]} = inbox(user)

    assert user |> as() |> delete("/notifications") |> response(204)
    assert inbox(user) == %{"unread" => 0, "data" => []}
    assert user |> as() |> post("/notifications/read") |> response(204)
  end

  test "redelivered events are stored and pushed once", %{user: user, private_key: key} do
    {:ok, socket} = connect_socket(jwt(key, %{"sub" => user}))
    {:ok, _, _} = subscribe_and_join(socket, "notifications:#{user}", %{})

    publish(user, "price_drop", 1)
    assert_push("notification", %{type: "price_drop", read: false})
    publish(user, "price_drop", 1)
    refute_push("notification", _, 50)
    assert %{"data" => [_]} = inbox(user)
  end

  test "only the latest hundred are kept", %{user: user} do
    for n <- 1..105, do: publish(user, "price_drop", n)
    data = inbox(user)["data"]
    assert length(data) == 100
    assert List.last(data)["id"] == "#{@send}-0-6"
  end

  test "malformed events are skipped", %{user: user} do
    for value <- [
          "not json",
          "[]",
          ~s({"user_id":"admin","type":"x","data":{}}),
          ~s({"user_id":"#{user}","type":5,"data":{}}),
          ~s({"user_id":"#{user}","type":"x"})
        ] do
      assert Kafka.handle_event(@send, value, "id", 1) == :ok
    end

    assert inbox(user)["data"] == []
  end

  test "account events", %{user: user} do
    event = fn name -> Jason.encode!(%{user_id: user, event: name}) end
    Kafka.handle_event("polymarket.users.registered", event.("user.registered"), "r-0-1", 1)
    assert %{"data" => [%{"type" => "welcome"}]} = inbox(user)

    @endpoint.subscribe("user_socket:#{user}")
    Kafka.handle_event("polymarket.users.disabled", event.("user.disabled"), "d-0-1", 2)
    assert_receive %Phoenix.Socket.Broadcast{event: "disconnect"}
    assert length(inbox(user)["data"]) == 1

    Kafka.handle_event("polymarket.users.deleted", event.("user.deleted"), "x-0-1", 3)
    assert inbox(user)["data"] == []
  end

  test "users only reach their own notifications", %{user: user, private_key: key} do
    {:ok, socket} = connect_socket(jwt(key, %{"sub" => uuid()}))

    assert {:error, %{reason: "unauthorized"}} =
             subscribe_and_join(socket, "notifications:#{user}", %{})

    assert :error = connect_socket(nil)

    conn = put_req_header(build_conn(), "x-user-id", user)
    assert conn |> get("/notifications") |> json_response(401)
    wrong = put_req_header(conn, "x-internal-service-token", "guess")
    assert wrong |> get("/notifications") |> json_response(401)
  end

  test "sockets close when the token expires", %{user: user, private_key: key} do
    token = jwt(key, %{"sub" => user, "exp" => System.system_time(:second) + 1})
    {:ok, socket} = connect_socket(token)
    {:ok, _, _} = subscribe_and_join(socket, "notifications:#{user}", %{})
    assert_receive %Phoenix.Socket.Broadcast{event: "disconnect"}, 1_500
  end

  test "health" do
    assert build_conn() |> get("/health") |> json_response(200)
    assert build_conn() |> get("/health/ready") |> json_response(200)
  end
end
