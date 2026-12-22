defmodule ChatServiceWeb.ConversationTest do
  use ChatServiceWeb.ChatCase

  alias ChatService.{Chat, FakeListings, Kafka, Repo}

  defp write(user, listing_id, body) do
    post(as(user), "/conversations", Jason.encode!(%{listing_id: listing_id, body: body}))
  end

  defp reply(user, id, body) do
    post(as(user), "/conversations/#{id}/messages", Jason.encode!(%{body: body}))
  end

  defp start!(ctx) do
    write(ctx.buyer, FakeListings.add(ctx.seller), "Mai e disponibilă?")
    |> json_response(201)
    |> get_in(["conversation", "id"])
  end

  test "a buyer and a seller talk about a listing", ctx do
    listing_id = FakeListings.add(ctx.seller)
    first = write(ctx.buyer, listing_id, "  Mai e disponibilă?  ") |> json_response(201)
    id = first["conversation"]["id"]

    assert first["message"]["body"] == "Mai e disponibilă?"
    assert first["conversation"]["role"] == "buyer"
    assert first["conversation"]["other_user_id"] == ctx.seller

    # Writing again from the listing page continues the same conversation.
    again = write(ctx.buyer, listing_id, "Bună!") |> json_response(201)
    assert again["conversation"]["id"] == id

    assert %{"data" => [inbox], "has_next" => false} =
             ctx.seller |> as() |> get("/conversations") |> json_response(200)

    assert inbox["unread"] == 2
    assert inbox["role"] == "seller"
    assert inbox["last_message"]["body"] == "Bună!"

    assert inbox["listing"] == %{
             "id" => listing_id,
             "title" => "Bicicletă",
             "image" => "/api/v1/images/a_sm.webp"
           }

    assert ctx.seller |> as() |> get("/conversations/unread") |> json_response(200) == %{
             "unread" => 2
           }

    assert ctx.seller |> as() |> post("/conversations/#{id}/read") |> response(204)

    assert ctx.seller |> as() |> get("/conversations/unread") |> json_response(200) == %{
             "unread" => 0
           }

    reply(ctx.seller, id, "Da, este.") |> json_response(201)

    assert %{"data" => messages, "has_more" => false} =
             ctx.buyer |> as() |> get("/conversations/#{id}/messages") |> json_response(200)

    assert Enum.map(messages, &{&1["body"], &1["read"]}) == [
             {"Mai e disponibilă?", true},
             {"Bună!", true},
             {"Da, este.", false}
           ]
  end

  test "strangers cannot see or touch a conversation", ctx do
    id = start!(ctx)
    stranger = Ecto.UUID.generate()

    for {method, path} <- [
          get: "",
          get: "/messages",
          post: "/messages",
          post: "/read",
          put: "/block",
          delete: "/block"
        ] do
      conn = dispatch(as(stranger), @endpoint, method, "/conversations/#{id}#{path}", "{}")
      assert {method, path, conn.status} == {method, path, 404}
    end

    assert stranger |> as() |> get("/conversations") |> json_response(200) |> Map.get("data") ==
             []

    assert {:ok, socket} =
             connect_socket(jwt(ctx.private_key, %{"sub" => stranger}))

    assert {:error, %{reason: "not_found"}} =
             subscribe_and_join(socket, "conversation:#{id}", %{})
  end

  test "requests that did not come through the gateway are refused", ctx do
    conn = build_conn() |> put_req_header("x-user-id", ctx.buyer)
    assert conn |> get("/conversations") |> json_response(401)

    wrong = put_req_header(conn, "x-internal-service-token", "guess")
    assert wrong |> get("/conversations") |> json_response(401)
    assert "not-a-user" |> as() |> get("/conversations") |> json_response(401)
  end

  test "conversations can only be started about someone else's live listing", ctx do
    own = FakeListings.add(ctx.buyer)
    sold = FakeListings.add(ctx.seller, %{"status" => "sold"})
    broken = FakeListings.add(ctx.seller, %{"broken" => true})

    assert write(ctx.buyer, own, "Eu").status == 409
    assert write(ctx.buyer, sold, "Bună").status == 409
    assert write(ctx.buyer, broken, "Bună").status == 503
    assert write(ctx.buyer, String.duplicate("a", 24), "Bună").status == 404
    assert write(ctx.buyer, "../internal/listings", "Bună").status == 404
    assert write(ctx.buyer, nil, "Bună").status == 404
    assert Repo.aggregate(ChatService.Conversation, :count) == 0
  end

  test "invalid messages are refused", ctx do
    id = start!(ctx)

    for body <- ["", "   ", nil, 5, %{}, String.duplicate("x", 4001), "a\0b"] do
      assert {body, reply(ctx.buyer, id, body).status} == {body, 422}
    end

    assert reply(ctx.buyer, id, String.duplicate("ș", 4000)).status == 201
    assert ctx.buyer |> as() |> get("/conversations/nope/messages") |> json_response(404)

    assert ctx.buyer
           |> as()
           |> get("/conversations/#{id}/messages?before=nope")
           |> json_response(404)
  end

  test "older messages are paged without gaps", ctx do
    id = start!(ctx)
    now = DateTime.utc_now()

    rows =
      for n <- 1..120 do
        %{
          id: Ecto.UUID.generate(),
          conversation_id: id,
          sender_id: ctx.seller,
          body: "#{n}",
          is_read: false,
          # Pairs share a timestamp, so ordering has to fall back to the id.
          created_at: DateTime.add(now, div(n, 2) - 3600)
        }
      end

    Repo.insert_all(ChatService.Message, rows)

    page = fn before ->
      query = if before, do: "?before=#{before}", else: ""

      ctx.buyer
      |> as()
      |> get("/conversations/#{id}/messages#{query}")
      |> json_response(200)
    end

    one = page.(nil)
    two = page.(hd(one["data"])["id"])
    three = page.(hd(two["data"])["id"])

    assert Enum.map([one, two, three], &{length(&1["data"]), &1["has_more"]}) ==
             [{50, true}, {50, true}, {21, false}]

    all = three["data"] ++ two["data"] ++ one["data"]
    assert all |> Enum.uniq_by(& &1["id"]) |> length() == 121
    assert List.last(all)["body"] == "Mai e disponibilă?"
    assert all == Enum.sort_by(all, &{&1["created_at"], &1["id"]})
  end

  test "a blocked user can no longer write, on any listing", ctx do
    id = start!(ctx)
    assert ctx.seller |> as() |> put("/conversations/#{id}/block") |> response(204)
    assert ctx.seller |> as() |> put("/conversations/#{id}/block") |> response(204)

    assert reply(ctx.buyer, id, "Alo?").status == 403
    assert write(ctx.buyer, FakeListings.add(ctx.seller), "Alo?").status == 403

    assert ctx.seller
           |> as()
           |> get("/conversations/#{id}")
           |> json_response(200)
           |> Map.get("blocked")

    # The other side learns of it only when writing.
    refute ctx.buyer
           |> as()
           |> get("/conversations/#{id}")
           |> json_response(200)
           |> Map.get("blocked")

    assert ctx.seller |> as() |> delete("/conversations/#{id}/block") |> response(204)
    assert reply(ctx.buyer, id, "Alo?").status == 201
  end

  test "flooding is stopped", ctx do
    id = start!(ctx)
    for n <- 2..30, do: assert(reply(ctx.buyer, id, "#{n}").status == 201)
    assert reply(ctx.buyer, id, "31").status == 429
    assert reply(ctx.seller, id, "ok").status == 201
  end

  test "participants receive messages, read receipts and typing live", ctx do
    id = start!(ctx)
    topic = "conversation:#{id}"

    {:ok, buyer} = connect_socket(jwt(ctx.private_key, %{"sub" => ctx.buyer}))
    {:ok, _, buyer} = subscribe_and_join(buyer, topic, %{})

    reply(ctx.seller, id, "Da")
    assert_push("new_message", %{body: "Da", sender_id: sender})
    assert sender == ctx.seller

    ctx.seller |> as() |> post("/conversations/#{id}/read")
    assert_push("read", %{user_id: reader})
    assert reader == ctx.seller

    push(buyer, "typing", %{})
    push(buyer, "typing", %{})
    assert_broadcast("typing", %{user_id: typist})
    assert typist == ctx.buyer
    refute_broadcast("typing", _, 50)
  end

  test "sockets need a valid token and close when it expires", ctx do
    assert :error = connect_socket(nil)
    assert :error = connect_socket(jwt(ctx.private_key, %{"sub" => ctx.buyer, "exp" => 1}))

    id = start!(ctx)
    expires_at = System.system_time(:second) + 1
    token = jwt(ctx.private_key, %{"sub" => ctx.buyer, "exp" => expires_at})
    {:ok, socket} = connect_socket(token)
    {:ok, _, _} = subscribe_and_join(socket, "conversation:#{id}", %{})
    assert_receive %Phoenix.Socket.Broadcast{event: "disconnect"}, 1_500
  end

  test "deleting an account erases its conversations and closes its sockets", ctx do
    id = start!(ctx)
    ctx.seller |> as() |> put("/conversations/#{id}/block")
    @endpoint.subscribe("user_socket:#{ctx.buyer}")

    Kafka.handle_event(~s({"event":"user.disabled","user_id":"#{ctx.buyer}"}))
    assert_receive %Phoenix.Socket.Broadcast{event: "disconnect"}
    assert {:ok, _} = Chat.get(ctx.seller, id)

    Kafka.handle_event(~s({"event":"user.deleted","user_id":"#{ctx.buyer}"}))
    assert {:error, :not_found} = Chat.get(ctx.seller, id)
    assert Repo.aggregate(ChatService.Message, :count) == 0
    assert Repo.aggregate(ChatService.Block, :count) == 0
  end

  test "health does not need a login" do
    assert build_conn() |> get("/health") |> json_response(200)
    assert build_conn() |> get("/health/ready") |> json_response(200)
    assert build_conn() |> get("/nope") |> json_response(404)
  end
end
