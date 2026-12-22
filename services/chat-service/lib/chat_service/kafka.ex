defmodule ChatService.Kafka do
  @moduledoc """
  Publishes notifications and follows account events: a disabled or deleted user
  loses the open sockets, a deleted one also the conversations.
  """
  use Supervisor
  require Logger

  @behaviour :brod_group_subscriber_v2

  @client :chat_kafka
  @notifications "polymarket.notifications.send"
  @account_topics ["polymarket.users.deleted", "polymarket.users.disabled"]

  def start_link(_opts), do: Supervisor.start_link(__MODULE__, [], name: __MODULE__)

  @impl Supervisor
  def init(_opts) do
    brokers = Application.fetch_env!(:chat_service, :kafka_brokers)
    :ok = :brod.start_client(brokers, @client, auto_start_producers: true)

    subscriber = %{
      client: @client,
      group_id: "chat-service",
      topics: @account_topics,
      cb_module: __MODULE__,
      message_type: :message,
      init_data: [],
      consumer_config: [begin_offset: :earliest]
    }

    children = [
      %{
        id: :account_events,
        start: {:brod_group_subscriber_v2, :start_link, [subscriber]}
      }
    ]

    Supervisor.init(children, strategy: :one_for_one)
  end

  @doc "Best effort: a message must be delivered even if nobody can be notified of it."
  def notify(user_id, type, data) do
    if Application.fetch_env!(:chat_service, :kafka?) do
      payload = %{user_id: user_id, type: type, data: data, ts: DateTime.utc_now()}

      Task.start(fn -> publish(user_id, Jason.encode!(payload)) end)
    end

    :ok
  end

  defp publish(key, value) do
    with {:error, reason} <- :brod.produce_sync(@client, @notifications, :hash, key, value) do
      Logger.error("[Kafka] notification lost: #{inspect(reason)}")
    end
  end

  @impl :brod_group_subscriber_v2
  def init(_group, data), do: {:ok, data}

  @impl :brod_group_subscriber_v2
  def handle_message({:kafka_message, _offset, _key, value, _op, _ts, _headers}, state) do
    handle_event(value)
    {:ok, :commit, state}
  end

  @doc false
  def handle_event(value) do
    with {:ok, %{"user_id" => id} = event} <- Jason.decode(value),
         {:ok, user_id} <- Ecto.UUID.cast(id) do
      if event["event"] == "user.deleted", do: ChatService.Chat.forget_user(user_id)
      ChatServiceWeb.Endpoint.broadcast("user_socket:#{user_id}", "disconnect", %{})
      :ok
    else
      _ -> Logger.warning("[Kafka] skipped a malformed account event")
    end
  end
end
