defmodule ChatService.Chat do
  @moduledoc """
  Conversations and messages. Every function takes the calling user first and
  answers `{:error, :not_found}` for conversations they are not part of.
  """
  import Ecto.Query

  alias ChatService.{Block, Conversation, Kafka, Listings, Message, Repo}
  alias ChatServiceWeb.Endpoint

  @conversations_per_page 20
  @messages_per_page 50
  @messages_per_minute 30
  @new_conversations_per_hour 20

  @type error ::
          :not_found
          | :blocked
          | :too_many
          | :own_listing
          | :listing_unavailable
          | :unavailable
          | Ecto.Changeset.t()

  @doc "Writes to the seller of a listing, continuing the existing conversation if there is one."
  def start(user_id, listing_id, attrs) do
    # Validated first so that a bad message does not cost a lookup.
    changeset = Message.changeset(%Message{}, attrs)

    with {:ok, _message} <- Ecto.Changeset.apply_action(changeset, :insert),
         {:ok, listing} <- Listings.fetch(listing_id),
         :ok <- if(listing.seller_id == user_id, do: {:error, :own_listing}, else: :ok),
         {:ok, conversation} <- find_or_create(user_id, listing),
         {:ok, message} <- send_message(user_id, conversation.id, attrs) do
      {:ok, conversation, message}
    end
  end

  defp find_or_create(buyer_id, listing) do
    existing =
      Repo.get_by(Conversation,
        listing_id: listing.id,
        buyer_id: buyer_id,
        seller_id: listing.seller_id
      )

    cond do
      existing -> {:ok, existing}
      not listing.active? -> {:error, :listing_unavailable}
      blocked?(listing.seller_id, buyer_id) -> {:error, :blocked}
      recent_conversations(buyer_id) >= @new_conversations_per_hour -> {:error, :too_many}
      true -> {:ok, create(buyer_id, listing)}
    end
  end

  defp create(buyer_id, listing) do
    key = [listing_id: listing.id, buyer_id: buyer_id, seller_id: listing.seller_id]

    Repo.insert!(
      struct!(Conversation, key ++ [listing_title: listing.title, listing_image: listing.image]),
      on_conflict: :nothing,
      conflict_target: [:listing_id, :buyer_id, :seller_id]
    )

    # Two first messages may race; both must end up in the row that won.
    Repo.get_by!(Conversation, key)
  end

  def send_message(user_id, conversation_id, attrs) do
    with {:ok, conversation} <- get(user_id, conversation_id),
         recipient_id = Conversation.other_party(conversation, user_id),
         :ok <- if(blocked?(recipient_id, user_id), do: {:error, :blocked}, else: :ok),
         :ok <- if(flooding?(user_id), do: {:error, :too_many}, else: :ok),
         first_unread? = not unread_from?(conversation.id, user_id),
         {:ok, message} <- insert_message(conversation, user_id, attrs) do
      Endpoint.broadcast("conversation:#{conversation.id}", "new_message", message_json(message))

      # One notification per burst: the next follows once these have been read.
      if first_unread?, do: notify(recipient_id, conversation, message)

      {:ok, message}
    end
  end

  defp insert_message(conversation, user_id, attrs) do
    Repo.transaction(fn ->
      changeset =
        Message.changeset(
          %Message{conversation_id: conversation.id, sender_id: user_id},
          attrs
        )

      case Repo.insert(changeset) do
        {:ok, message} ->
          touch = from(c in Conversation, where: c.id == ^conversation.id)
          Repo.update_all(touch, set: [updated_at: message.created_at])
          message

        {:error, changeset} ->
          Repo.rollback(changeset)
      end
    end)
  end

  defp notify(recipient_id, conversation, message) do
    Kafka.notify(recipient_id, "message_received", %{
      conversation_id: conversation.id,
      listing_id: conversation.listing_id,
      title: conversation.listing_title,
      preview: String.slice(message.body, 0, 80)
    })
  end

  def get(user_id, conversation_id) do
    with {:ok, id} <- Ecto.UUID.cast(conversation_id),
         %Conversation{} = conversation <- Repo.one(from(c in mine(user_id), where: c.id == ^id)) do
      {:ok, conversation}
    else
      _ -> {:error, :not_found}
    end
  end

  @doc "Newest first, with the last message and the number of unread ones."
  def list(user_id, page) do
    rows =
      Repo.all(
        from(c in mine(user_id),
          order_by: [desc: c.updated_at, desc: c.id],
          offset: ^((page - 1) * @conversations_per_page),
          limit: ^(@conversations_per_page + 1)
        )
      )

    conversations = Enum.take(rows, @conversations_per_page)

    %{
      data: with_details(conversations, user_id),
      page: page,
      limit: @conversations_per_page,
      has_next: length(rows) > @conversations_per_page
    }
  end

  def details(user_id, conversation), do: hd(with_details([conversation], user_id))

  defp with_details(conversations, user_id) do
    ids = Enum.map(conversations, & &1.id)

    last_messages =
      from(m in Message,
        where: m.conversation_id in ^ids,
        distinct: m.conversation_id,
        order_by: [asc: m.conversation_id, desc: m.created_at, desc: m.id]
      )
      |> Repo.all()
      |> Map.new(&{&1.conversation_id, &1})

    unread =
      from(m in unread(user_id),
        where: m.conversation_id in ^ids,
        group_by: m.conversation_id,
        select: {m.conversation_id, count()}
      )
      |> Repo.all()
      |> Map.new()

    blocked =
      from(b in Block, where: b.blocker_id == ^user_id, select: b.blocked_id)
      |> Repo.all()
      |> MapSet.new()

    for conversation <- conversations do
      other_id = Conversation.other_party(conversation, user_id)
      last = last_messages[conversation.id]

      %{
        id: conversation.id,
        listing: %{
          id: conversation.listing_id,
          title: conversation.listing_title,
          image: conversation.listing_image
        },
        role: if(conversation.buyer_id == user_id, do: "buyer", else: "seller"),
        other_user_id: other_id,
        blocked: MapSet.member?(blocked, other_id),
        last_message: last && message_json(last),
        unread: Map.get(unread, conversation.id, 0),
        updated_at: conversation.updated_at
      }
    end
  end

  @doc "A page of messages, oldest first. `before` is the id of the oldest message already shown."
  def messages(user_id, conversation_id, before) do
    with {:ok, conversation} <- get(user_id, conversation_id),
         {:ok, query} <- older_than(conversation.id, before) do
      rows =
        Repo.all(
          from(m in query,
            order_by: [desc: m.created_at, desc: m.id],
            limit: ^(@messages_per_page + 1)
          )
        )

      page = rows |> Enum.take(@messages_per_page) |> Enum.reverse()

      {:ok, %{data: Enum.map(page, &message_json/1), has_more: length(rows) > @messages_per_page}}
    end
  end

  defp older_than(conversation_id, nil) do
    {:ok, from(m in Message, where: m.conversation_id == ^conversation_id)}
  end

  defp older_than(conversation_id, before) do
    with {:ok, id} <- Ecto.UUID.cast(before),
         %Message{} = oldest <-
           Repo.get_by(Message, id: id, conversation_id: conversation_id) do
      {:ok,
       from(m in Message,
         where: m.conversation_id == ^conversation_id,
         where:
           m.created_at < ^oldest.created_at or
             (m.created_at == ^oldest.created_at and m.id < ^oldest.id)
       )}
    else
      _ -> {:error, :not_found}
    end
  end

  def mark_read(user_id, conversation_id) do
    with {:ok, conversation} <- get(user_id, conversation_id) do
      query = from(m in unread(user_id), where: m.conversation_id == ^conversation.id)

      case Repo.update_all(query, set: [is_read: true]) do
        {0, _} -> :ok
        _ -> Endpoint.broadcast("conversation:#{conversation.id}", "read", %{user_id: user_id})
      end

      :ok
    end
  end

  def unread_count(user_id) do
    Repo.aggregate(
      from(m in unread(user_id),
        join: c in subquery(mine(user_id)),
        on: c.id == m.conversation_id
      ),
      :count
    )
  end

  def block(user_id, conversation_id) do
    with {:ok, conversation} <- get(user_id, conversation_id) do
      Repo.insert!(
        %Block{blocker_id: user_id, blocked_id: Conversation.other_party(conversation, user_id)},
        on_conflict: :nothing
      )

      :ok
    end
  end

  def unblock(user_id, conversation_id) do
    with {:ok, conversation} <- get(user_id, conversation_id) do
      other_id = Conversation.other_party(conversation, user_id)

      Repo.delete_all(
        from(b in Block, where: b.blocker_id == ^user_id and b.blocked_id == ^other_id)
      )

      :ok
    end
  end

  @doc "Erases everything tied to a deleted account."
  def forget_user(user_id) do
    Repo.transaction(fn ->
      Repo.delete_all(mine(user_id))

      Repo.delete_all(
        from(b in Block, where: b.blocker_id == ^user_id or b.blocked_id == ^user_id)
      )
    end)

    :ok
  end

  def message_json(%Message{} = message) do
    %{
      id: message.id,
      conversation_id: message.conversation_id,
      sender_id: message.sender_id,
      body: message.body,
      read: message.is_read,
      created_at: message.created_at
    }
  end

  defp mine(user_id) do
    from(c in Conversation, where: c.buyer_id == ^user_id or c.seller_id == ^user_id)
  end

  defp unread(user_id) do
    from(m in Message, where: not m.is_read and m.sender_id != ^user_id)
  end

  defp unread_from?(conversation_id, sender_id) do
    Repo.exists?(
      from(m in Message,
        where: m.conversation_id == ^conversation_id,
        where: m.sender_id == ^sender_id and not m.is_read
      )
    )
  end

  defp blocked?(blocker_id, blocked_id) do
    Repo.exists?(
      from(b in Block, where: b.blocker_id == ^blocker_id and b.blocked_id == ^blocked_id)
    )
  end

  defp flooding?(user_id) do
    since = DateTime.add(DateTime.utc_now(), -60)

    Repo.aggregate(
      from(m in Message, where: m.sender_id == ^user_id and m.created_at > ^since),
      :count
    ) >= @messages_per_minute
  end

  defp recent_conversations(buyer_id) do
    since = DateTime.add(DateTime.utc_now(), -3600)

    Repo.aggregate(
      from(c in Conversation, where: c.buyer_id == ^buyer_id and c.created_at > ^since),
      :count
    )
  end
end
