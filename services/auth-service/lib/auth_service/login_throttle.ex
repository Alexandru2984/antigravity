defmodule AuthService.LoginThrottle do
  @moduledoc """
  Slows down password guessing per account.

  The tight limit is keyed by account *and* address so that an attacker cannot
  lock the owner out from elsewhere; the loose account-wide limit catches guesses
  spread over many addresses.
  """
  alias AuthService.RedisPool

  @window_seconds 15 * 60
  @per_address 8
  @per_account 60

  def check(email, ip) do
    counts =
      Enum.map(keys(email, ip), fn {key, limit} ->
        case RedisPool.command(["GET", key]) do
          {:ok, count} when is_binary(count) -> {String.to_integer(count), limit}
          _ -> {0, limit}
        end
      end)

    if Enum.any?(counts, fn {count, limit} -> count >= limit end) do
      {:error, :too_many_attempts}
    else
      :ok
    end
  end

  def record_failure(email, ip) do
    commands =
      Enum.flat_map(keys(email, ip), fn {key, _limit} ->
        [["INCR", key], ["EXPIRE", key, @window_seconds, "NX"]]
      end)

    RedisPool.transaction(commands)
    :ok
  end

  def reset(email, ip) do
    [{address_key, _} | _] = keys(email, ip)
    RedisPool.command(["DEL", address_key])
    :ok
  end

  # Hashed so that Redis never holds a list of who tried to sign in.
  defp keys(email, ip) do
    [
      {"login_fail:#{digest([email, "|", to_string(ip)])}", @per_address},
      {"login_fail:#{digest(email)}", @per_account}
    ]
  end

  defp digest(data), do: :sha256 |> :crypto.hash(data) |> Base.encode16(case: :lower)
end
