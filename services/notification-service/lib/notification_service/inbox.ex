defmodule NotificationService.Inbox do
  @moduledoc """
  The latest notifications of every user, kept in a Redis sorted set scored by
  time. Storing the same notification twice has no effect, which makes Kafka
  redeliveries harmless.
  """

  @redis NotificationService.Redis
  @kept 100
  @ttl_seconds 90 * 24 * 3600

  @doc "Stores a notification and pushes it to the user's open sockets."
  def deliver(user_id, %{id: _, type: _, data: _} = notification, timestamp_ms) do
    item = Map.put(notification, :created_at, iso8601(timestamp_ms))

    {:ok, [added | _]} =
      Redix.transaction_pipeline(@redis, [
        ["ZADD", key(user_id), timestamp_ms, Jason.encode!(item)],
        ["ZREMRANGEBYRANK", key(user_id), 0, -(@kept + 1)],
        ["EXPIRE", key(user_id), @ttl_seconds]
      ])

    if added == 1 do
      NotificationServiceWeb.Endpoint.broadcast(
        "notifications:#{user_id}",
        "notification",
        Map.put(item, :read, false)
      )
    end

    :ok
  end

  @doc "Newest first."
  def list(user_id) do
    with {:ok, [seen, flat]} <-
           Redix.pipeline(@redis, [
             ["GET", seen_key(user_id)],
             ["ZREVRANGE", key(user_id), 0, @kept - 1, "WITHSCORES"]
           ]) do
      seen = String.to_integer(seen || "0")

      data =
        for [item, score] <- Enum.chunk_every(flat, 2) do
          item |> Jason.decode!() |> Map.put("read", String.to_integer(score) <= seen)
        end

      {:ok, %{data: data, unread: Enum.count(data, &(not &1["read"]))}}
    end
  end

  def mark_all_read(user_id) do
    newest = Redix.command(@redis, ["ZREVRANGE", key(user_id), 0, 0, "WITHSCORES"])

    with {:ok, [_item, score]} <- newest,
         {:ok, _} <- Redix.command(@redis, ["SET", seen_key(user_id), score, "EX", @ttl_seconds]) do
      :ok
    else
      {:ok, []} -> :ok
      {:error, _} = error -> error
    end
  end

  def clear(user_id) do
    with {:ok, _} <- Redix.command(@redis, ["DEL", key(user_id), seen_key(user_id)]), do: :ok
  end

  defp key(user_id), do: "notifications:#{user_id}"
  defp seen_key(user_id), do: "notifications:#{user_id}:seen"

  defp iso8601(ms), do: ms |> DateTime.from_unix!(:millisecond) |> DateTime.to_iso8601()
end
