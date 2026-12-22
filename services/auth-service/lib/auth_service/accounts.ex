defmodule AuthService.Accounts do
  @moduledoc """
  The Accounts context — registration, login, sessions and account lifecycle.
  """
  import Ecto.Query

  alias AuthService.Accounts.User
  alias AuthService.Guardian
  alias AuthService.Kafka.Producer, as: KafkaProducer
  alias AuthService.LoginThrottle
  alias AuthService.Repo
  alias AuthService.Sessions

  @access_token_ttl_seconds 15 * 60
  @page_size 25

  # ── Registration & login ───────────────────────────────────────

  def register_user(attrs, context \\ %{}) do
    with {:ok, user} <- %User{} |> User.registration_changeset(attrs) |> Repo.insert(),
         {:ok, tokens} <- open_session(user, context) do
      publish("polymarket.users.registered", "user.registered", user, %{email: user.email})
      {:ok, user, tokens}
    end
  end

  def login(email, password, context \\ %{})

  def login(email, password, context) when is_binary(email) and is_binary(password) do
    email = User.normalize_email(email)
    ip = context[:ip]

    with :ok <- LoginThrottle.check(email, ip),
         {:ok, user} <- authenticate(email, password) do
      LoginThrottle.reset(email, ip)
      touch_last_login(user)
      publish("polymarket.users.logged_in", "user.logged_in", user)
      open_session(user, context)
    else
      {:error, :invalid_credentials} = error ->
        LoginThrottle.record_failure(email, ip)
        error

      error ->
        error
    end
  end

  def login(_email, _password, _context), do: {:error, :invalid_credentials}

  defp authenticate(email, password) do
    user = Repo.get_by(User, email: email)

    cond do
      is_nil(user) ->
        # Spend the same time as a real check so accounts cannot be enumerated.
        Bcrypt.no_user_verify()
        {:error, :invalid_credentials}

      not User.verify_password(user, password) ->
        {:error, :invalid_credentials}

      # Only reveal the account state to somebody who knows the password.
      not user.is_active ->
        {:error, :account_disabled}

      true ->
        {:ok, user}
    end
  end

  # ── Sessions ───────────────────────────────────────────────────

  def refresh_tokens(refresh_token) do
    with {:ok, session} <- Sessions.rotate(refresh_token),
         {:ok, user} <- fetch_active_user(session.user_id) do
      issue_tokens(user, session)
    else
      {:error, :user_not_active, user_id} ->
        Sessions.revoke_all(user_id)
        {:error, :invalid_refresh_token}

      {:error, reason} ->
        {:error, reason}
    end
  end

  def logout(refresh_token), do: Sessions.revoke_token(refresh_token)

  defp fetch_active_user(user_id) do
    case Repo.get(User, user_id) do
      %User{is_active: true} = user -> {:ok, user}
      _ -> {:error, :user_not_active, user_id}
    end
  end

  defp open_session(user, context) do
    with {:ok, session} <- Sessions.create(user.id, context) do
      issue_tokens(user, session)
    end
  end

  defp issue_tokens(user, session) do
    with {:ok, access_token, _claims} <-
           Guardian.encode_and_sign(user, %{"sid" => session.id},
             token_type: "access",
             ttl: {@access_token_ttl_seconds, :second}
           ) do
      {:ok,
       %{
         access_token: access_token,
         refresh_token: session.refresh_token,
         token_type: "bearer",
         expires_in: @access_token_ttl_seconds,
         user: user
       }}
    end
  end

  # ── Account lifecycle ──────────────────────────────────────────

  @doc "Changes the password and signs out every other device."
  def change_password(user, current_password, new_password, session_id) do
    with :ok <- confirm_password(user, current_password),
         {:ok, user} <-
           user |> User.password_changeset(%{password: new_password}) |> Repo.update() do
      Sessions.revoke_all(user.id, except: session_id)
      {:ok, user}
    end
  end

  @doc "Erases the account. Other services clean up on `user.deleted`."
  def delete_account(user, password) do
    with :ok <- confirm_password(user, password),
         {:ok, user} <- user |> User.erasure_changeset() |> Repo.update() do
      Sessions.revoke_all(user.id)
      publish("polymarket.users.deleted", "user.deleted", user)
      :ok
    end
  end

  defp confirm_password(user, password) when is_binary(password) do
    if User.verify_password(user, password), do: :ok, else: {:error, :invalid_credentials}
  end

  defp confirm_password(_user, _password), do: {:error, :invalid_credentials}

  # ── Administration ─────────────────────────────────────────────

  def list_users(params) do
    page = params |> Map.get("page") |> parse_page()

    query =
      case Map.get(params, "q") do
        term when is_binary(term) and term != "" ->
          pattern = "%" <> String.replace(term, ~r/([\\%_])/, "\\\\\\1") <> "%"
          from(u in User.existing(), where: ilike(u.email, ^pattern))

        _ ->
          User.existing()
      end

    %{
      users:
        Repo.all(
          from(u in query,
            order_by: [desc: u.inserted_at, desc: u.id],
            limit: @page_size,
            offset: ^((page - 1) * @page_size)
          )
        ),
      total: Repo.aggregate(query, :count),
      page: page,
      limit: @page_size
    }
  end

  def set_active(%User{id: admin_id}, admin_id, _is_active), do: {:error, :cannot_change_self}

  def set_active(_admin, user_id, is_active) when is_boolean(is_active) do
    with {:ok, user_id} <- Ecto.UUID.cast(user_id),
         %User{} = user <- Repo.get(User.existing(), user_id),
         {:ok, user} <- user |> User.status_changeset(is_active) |> Repo.update() do
      unless is_active do
        Sessions.revoke_all(user.id)
        publish("polymarket.users.disabled", "user.disabled", user)
      end

      {:ok, user}
    else
      {:error, %Ecto.Changeset{}} = error -> error
      _ -> {:error, :not_found}
    end
  end

  # ── Helpers ────────────────────────────────────────────────────

  defp parse_page(value) do
    case Integer.parse(to_string(value)) do
      {page, ""} when page in 1..10_000 -> page
      _ -> 1
    end
  end

  defp publish(topic, event, user, extra \\ %{}) do
    KafkaProducer.produce(
      topic,
      Map.merge(extra, %{
        event: event,
        user_id: user.id,
        ts: DateTime.utc_now() |> DateTime.to_iso8601()
      })
    )
  end

  defp touch_last_login(user) do
    user
    |> Ecto.Changeset.change(%{last_login_at: DateTime.utc_now() |> DateTime.truncate(:second)})
    |> Repo.update()
  end
end
