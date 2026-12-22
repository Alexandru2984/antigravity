defmodule AuthService.Sessions do
  @moduledoc """
  Refresh-token sessions, stored in Redis.

  A refresh token is `<session id>.<secret>`; Redis only ever sees the SHA-256 of
  the secret, so a dump of the store cannot be replayed. Each use rotates the
  secret atomically. Presenting a secret that was already rotated away means the
  token leaked, and kills the session.
  """
  alias AuthService.RedisPool
  alias AuthService.Token

  @ttl_seconds 30 * 24 * 60 * 60

  # Two tabs may refresh with the same cookie at the same moment. Within this
  # window the previous secret still yields an access token, but never a new
  # refresh token.
  @reuse_grace_seconds 10

  # KEYS[1] session key; ARGV: presented hash, next hash, now, grace, ttl
  @rotate_script """
  local s = redis.call('HMGET', KEYS[1], 'token_hash', 'previous_hash', 'rotated_at', 'user_id')
  if not s[1] then return {'missing'} end
  if s[1] == ARGV[1] then
    redis.call('HSET', KEYS[1], 'token_hash', ARGV[2], 'previous_hash', ARGV[1],
      'rotated_at', ARGV[3], 'last_used_at', ARGV[3])
    redis.call('EXPIRE', KEYS[1], ARGV[5])
    return {'rotated', s[4]}
  end
  if s[2] == ARGV[1] then
    if tonumber(ARGV[3]) - tonumber(s[3]) <= tonumber(ARGV[4]) then
      return {'grace', s[4]}
    end
    redis.call('DEL', KEYS[1])
    return {'reused', s[4]}
  end
  return {'missing'}
  """

  @type context :: %{optional(:ip) => String.t(), optional(:user_agent) => String.t()}

  def ttl_seconds, do: @ttl_seconds

  @spec create(String.t(), context()) :: {:ok, map()} | {:error, term()}
  def create(user_id, context \\ %{}) do
    id = Ecto.UUID.generate()
    secret = Token.generate_opaque()
    now = now()

    commands = [
      [
        "HSET",
        session_key(id),
        "user_id",
        user_id,
        "token_hash",
        hash(secret),
        "previous_hash",
        "",
        "rotated_at",
        now,
        "created_at",
        now,
        "last_used_at",
        now,
        "ip",
        truncate(context[:ip]),
        "user_agent",
        truncate(context[:user_agent])
      ],
      ["EXPIRE", session_key(id), @ttl_seconds],
      ["SADD", index_key(user_id), id],
      ["EXPIRE", index_key(user_id), @ttl_seconds]
    ]

    with {:ok, _} <- RedisPool.transaction(commands) do
      {:ok, %{id: id, refresh_token: "#{id}.#{secret}"}}
    end
  end

  @doc """
  Exchanges a refresh token. `refresh_token` in the result is `nil` when the call
  lost a race against another tab, which already received the new cookie.
  """
  def rotate(refresh_token) do
    with {:ok, id, secret} <- parse(refresh_token) do
      next = Token.generate_opaque()

      command = [
        "EVAL",
        @rotate_script,
        1,
        session_key(id),
        hash(secret),
        hash(next),
        now(),
        @reuse_grace_seconds,
        @ttl_seconds
      ]

      case RedisPool.command(command) do
        {:ok, ["rotated", user_id]} ->
          {:ok, %{id: id, user_id: user_id, refresh_token: "#{id}.#{next}"}}

        {:ok, ["grace", user_id]} ->
          {:ok, %{id: id, user_id: user_id, refresh_token: nil}}

        {:ok, ["reused", user_id]} ->
          RedisPool.command(["SREM", index_key(user_id), id])
          {:error, :token_reused}

        {:ok, ["missing"]} ->
          {:error, :invalid_refresh_token}

        {:error, reason} ->
          {:error, reason}
      end
    end
  end

  @doc "Ends the session a refresh token belongs to, if the token is genuine."
  def revoke_token(refresh_token) do
    with {:ok, id, secret} <- parse(refresh_token),
         {:ok, [user_id, stored]} when is_binary(stored) <-
           RedisPool.command(["HMGET", session_key(id), "user_id", "token_hash"]),
         true <- Plug.Crypto.secure_compare(stored, hash(secret)) do
      revoke(user_id, id)
    else
      _ -> :ok
    end
  end

  def list(user_id) do
    with {:ok, ids} <- RedisPool.command(["SMEMBERS", index_key(user_id)]) do
      sessions =
        ids
        |> Enum.map(&load(user_id, &1))
        |> Enum.reject(&is_nil/1)
        |> Enum.sort_by(& &1.last_used_at, {:desc, DateTime})

      {:ok, sessions}
    end
  end

  @doc "Revokes one session, but only if it belongs to `user_id`."
  def revoke(user_id, id) do
    with {:ok, 1} <- RedisPool.command(["SREM", index_key(user_id), id]),
         {:ok, _} <- RedisPool.command(["DEL", session_key(id)]) do
      :ok
    else
      {:ok, 0} -> {:error, :not_found}
      {:error, reason} -> {:error, reason}
    end
  end

  def revoke_all(user_id, opts \\ []) do
    keep = Keyword.get(opts, :except)

    with {:ok, ids} <- RedisPool.command(["SMEMBERS", index_key(user_id)]) do
      ids |> Enum.reject(&(&1 == keep)) |> Enum.each(&revoke(user_id, &1))
    end
  end

  defp load(user_id, id) do
    fields = ["created_at", "last_used_at", "ip", "user_agent"]

    case RedisPool.command(["HMGET", session_key(id) | fields]) do
      {:ok, [created_at, last_used_at, ip, user_agent]} when is_binary(created_at) ->
        %{
          id: id,
          created_at: to_datetime(created_at),
          last_used_at: to_datetime(last_used_at),
          ip: ip,
          user_agent: user_agent
        }

      _ ->
        # The session expired; drop the dangling reference.
        RedisPool.command(["SREM", index_key(user_id), id])
        nil
    end
  end

  defp parse(token) when is_binary(token) do
    with [id, secret] <- String.split(token, ".", parts: 2),
         {:ok, id} <- Ecto.UUID.cast(id),
         true <- secret =~ ~r/\A[0-9a-f]{64}\z/ do
      {:ok, id, secret}
    else
      _ -> {:error, :invalid_refresh_token}
    end
  end

  defp parse(_token), do: {:error, :invalid_refresh_token}

  defp hash(secret), do: :sha256 |> :crypto.hash(secret) |> Base.encode16(case: :lower)
  defp truncate(value), do: value |> to_string() |> String.slice(0, 200)
  defp now, do: System.system_time(:second)
  defp to_datetime(seconds), do: seconds |> String.to_integer() |> DateTime.from_unix!()
  defp session_key(id), do: "session:#{id}"
  defp index_key(user_id), do: "user_sessions:#{user_id}"
end
