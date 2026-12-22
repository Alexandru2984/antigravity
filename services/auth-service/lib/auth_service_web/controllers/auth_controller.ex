defmodule AuthServiceWeb.AuthController do
  @moduledoc """
  Sign-up, sign-in and token refresh.

  The refresh token travels only in an HttpOnly, SameSite=Strict cookie, out of
  reach of page scripts. Response bodies carry the short-lived access token.
  """
  use AuthServiceWeb, :controller

  require Logger

  alias AuthService.Accounts
  alias AuthService.Sessions

  @refresh_cookie "pm_refresh"

  # ── POST /auth/register ─────────────────────────────────────
  def register(conn, params) do
    case Accounts.register_user(params, request_context(conn)) do
      {:ok, _user, tokens} ->
        conn |> put_status(:created) |> render_tokens(tokens)

      {:error, %Ecto.Changeset{} = changeset} ->
        conn |> put_status(:unprocessable_entity) |> render(:error, changeset: changeset)

      {:error, reason} ->
        unavailable(conn, "register", reason)
    end
  end

  # ── POST /auth/login ────────────────────────────────────────
  def login(conn, params) do
    case Accounts.login(params["email"], params["password"], request_context(conn)) do
      {:ok, tokens} ->
        render_tokens(conn, tokens)

      {:error, :invalid_credentials} ->
        conn |> put_status(:unauthorized) |> render(:error, message: "Invalid email or password")

      {:error, :account_disabled} ->
        conn |> put_status(:forbidden) |> render(:error, message: "Account is disabled")

      {:error, :too_many_attempts} ->
        conn
        |> put_resp_header("retry-after", "900")
        |> put_status(:too_many_requests)
        |> render(:error, message: "Too many failed attempts, try again later")

      {:error, reason} ->
        unavailable(conn, "login", reason)
    end
  end

  # ── POST /auth/refresh ──────────────────────────────────────
  def refresh(conn, _params) do
    conn = fetch_cookies(conn)

    case Accounts.refresh_tokens(conn.cookies[@refresh_cookie]) do
      {:ok, tokens} ->
        render_tokens(conn, tokens)

      {:error, reason} when reason in [:invalid_refresh_token, :token_reused] ->
        if reason == :token_reused, do: Logger.warning("refresh token reuse detected")

        conn
        |> clear_refresh_cookie()
        |> put_status(:unauthorized)
        |> render(:error, message: "Invalid or expired refresh token")

      {:error, reason} ->
        unavailable(conn, "refresh", reason)
    end
  end

  # ── POST /auth/logout ───────────────────────────────────────
  def logout(conn, _params) do
    conn = fetch_cookies(conn)
    Accounts.logout(conn.cookies[@refresh_cookie])

    conn |> clear_refresh_cookie() |> send_resp(:no_content, "")
  end

  # ── Helpers ─────────────────────────────────────────────────
  @doc false
  def clear_refresh_cookie(conn) do
    delete_resp_cookie(conn, @refresh_cookie, cookie_options())
  end

  defp render_tokens(conn, %{refresh_token: nil} = tokens) do
    render(conn, :auth_response, tokens: tokens)
  end

  defp render_tokens(conn, tokens) do
    options = Keyword.put(cookie_options(), :max_age, Sessions.ttl_seconds())

    conn
    |> put_resp_cookie(@refresh_cookie, tokens.refresh_token, options)
    |> render(:auth_response, tokens: tokens)
  end

  defp cookie_options do
    [
      http_only: true,
      secure: Application.get_env(:auth_service, :secure_cookies?, true),
      same_site: "Strict",
      # Public path as seen by the browser, i.e. through the gateway.
      path: "/api/v1/auth"
    ]
  end

  defp request_context(conn) do
    %{
      ip: conn |> get_req_header("x-forwarded-for") |> List.first(),
      user_agent: conn |> get_req_header("user-agent") |> List.first()
    }
  end

  defp unavailable(conn, action, reason) do
    Logger.error("#{action} failed: #{inspect(reason)}")
    conn |> put_status(:service_unavailable) |> render(:error, message: "Please try again later")
  end
end
