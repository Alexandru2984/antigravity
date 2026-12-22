defmodule AuthServiceWeb.AccountController do
  use AuthServiceWeb, :controller

  alias AuthService.Accounts
  alias AuthServiceWeb.AuthController
  alias AuthServiceWeb.AuthJSON

  plug(:put_view, json: AuthJSON)

  def show(conn, _params), do: render(conn, :user, user: conn.assigns.current_user)

  def update_password(conn, params) do
    result =
      Accounts.change_password(
        conn.assigns.current_user,
        params["current_password"],
        params["new_password"],
        conn.assigns.session_id
      )

    case result do
      {:ok, _user} -> send_resp(conn, :no_content, "")
      {:error, reason} -> render_error(conn, reason)
    end
  end

  def delete(conn, params) do
    case Accounts.delete_account(conn.assigns.current_user, params["password"]) do
      :ok -> conn |> AuthController.clear_refresh_cookie() |> send_resp(:no_content, "")
      {:error, reason} -> render_error(conn, reason)
    end
  end

  # 422, not 401: the session is fine, only the confirmation was wrong.
  defp render_error(conn, :invalid_credentials) do
    conn
    |> put_status(:unprocessable_entity)
    |> render(:error, message: "Current password is incorrect")
  end

  defp render_error(conn, %Ecto.Changeset{} = changeset) do
    conn |> put_status(:unprocessable_entity) |> render(:error, changeset: changeset)
  end
end
