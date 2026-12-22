defmodule ChatServiceWeb.ConversationController do
  use Phoenix.Controller, formats: [:json]
  import Plug.Conn

  alias ChatService.Chat

  action_fallback(ChatServiceWeb.FallbackController)

  def index(conn, params) do
    json(conn, Chat.list(conn.assigns.user_id, page(params["page"])))
  end

  def create(conn, params) do
    user_id = conn.assigns.user_id

    with {:ok, conversation, message} <- Chat.start(user_id, params["listing_id"], params) do
      conn
      |> put_status(:created)
      |> json(%{
        conversation: Chat.details(user_id, conversation),
        message: Chat.message_json(message)
      })
    end
  end

  def unread(conn, _params) do
    json(conn, %{unread: Chat.unread_count(conn.assigns.user_id)})
  end

  def show(conn, %{"id" => id}) do
    user_id = conn.assigns.user_id

    with {:ok, conversation} <- Chat.get(user_id, id) do
      json(conn, Chat.details(user_id, conversation))
    end
  end

  def messages(conn, %{"id" => id} = params) do
    with {:ok, page} <- Chat.messages(conn.assigns.user_id, id, params["before"]) do
      json(conn, page)
    end
  end

  def reply(conn, %{"id" => id} = params) do
    with {:ok, message} <- Chat.send_message(conn.assigns.user_id, id, params) do
      conn |> put_status(:created) |> json(Chat.message_json(message))
    end
  end

  def read(conn, %{"id" => id}) do
    with :ok <- Chat.mark_read(conn.assigns.user_id, id), do: send_resp(conn, 204, "")
  end

  def block(conn, %{"id" => id}) do
    with :ok <- Chat.block(conn.assigns.user_id, id), do: send_resp(conn, 204, "")
  end

  def unblock(conn, %{"id" => id}) do
    with :ok <- Chat.unblock(conn.assigns.user_id, id), do: send_resp(conn, 204, "")
  end

  defp page(value) do
    with true <- is_binary(value),
         {page, ""} when page in 1..500 <- Integer.parse(value) do
      page
    else
      _ -> 1
    end
  end
end
