defmodule NotificationService.Kafka do
  @moduledoc """
  Turns events into notifications. Services ask for one by publishing
  `{user_id, type, data}` to `polymarket.notifications.send`; the wording is up
  to the client. Offsets are committed only after a notification is stored.
  """
  use Supervisor
  require Logger

  alias NotificationService.Inbox

  @behaviour :brod_group_subscriber_v2

  @client :notification_kafka
  @send "polymarket.notifications.send"
  @registered "polymarket.users.registered"
  @topics [@send, @registered, "polymarket.users.disabled", "polymarket.users.deleted"]

  def start_link(_opts), do: Supervisor.start_link(__MODULE__, [], name: __MODULE__)

  @impl Supervisor
  def init(_opts) do
    brokers = Application.fetch_env!(:notification_service, :kafka_brokers)
    :ok = :brod.start_client(brokers, @client, [])

    subscriber = %{
      client: @client,
      group_id: "notification-service",
      topics: @topics,
      cb_module: __MODULE__,
      message_type: :message,
      init_data: [],
      consumer_config: [begin_offset: :earliest]
    }

    children = [
      %{id: :events, start: {:brod_group_subscriber_v2, :start_link, [subscriber]}}
    ]

    Supervisor.init(children, strategy: :one_for_one)
  end

  @impl :brod_group_subscriber_v2
  def init(%{topic: topic, partition: partition}, _data) do
    {:ok, %{topic: topic, partition: partition}}
  end

  @impl :brod_group_subscriber_v2
  def handle_message({:kafka_message, offset, _key, value, _op, ts, _headers}, state) do
    handle_event(state.topic, value, "#{state.topic}-#{state.partition}-#{offset}", ts)
    {:ok, :commit, state}
  end

  @doc false
  def handle_event(topic, value, id, timestamp_ms) do
    with {:ok, %{"user_id" => user_id} = event} <- Jason.decode(value),
         {:ok, user_id} <- NotificationService.UserId.cast(user_id),
         :ok <- handle(topic, user_id, event, id, timestamp_ms) do
      :ok
    else
      _ -> Logger.warning("[Kafka] skipped a malformed event from #{topic}")
    end
  end

  defp handle(@send, user_id, %{"type" => type, "data" => data}, id, ts)
       when is_binary(type) and is_map(data) do
    Inbox.deliver(user_id, %{id: id, type: type, data: data}, ts)
  end

  defp handle(@registered, user_id, _event, id, ts) do
    Inbox.deliver(user_id, %{id: id, type: "welcome", data: %{}}, ts)
  end

  defp handle(_topic, user_id, %{"event" => event}, _id, _ts)
       when event in ["user.disabled", "user.deleted"] do
    if event == "user.deleted", do: :ok = Inbox.clear(user_id)
    NotificationServiceWeb.Endpoint.broadcast("user_socket:#{user_id}", "disconnect", %{})
  end

  defp handle(_topic, _user_id, _event, _id, _ts), do: :malformed
end
