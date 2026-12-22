defmodule AuthServiceWeb.AdminController do
  use AuthServiceWeb, :controller

  alias AuthService.Accounts
  alias AuthServiceWeb.AuthJSON

  plug(:put_view, json: AuthJSON)

  def index(conn, params), do: render(conn, :users, result: Accounts.list_users(params))

  def update_status(conn, %{"id" => id, "is_active" => is_active}) when is_boolean(is_active) do
    case Accounts.set_active(conn.assigns.current_user, id, is_active) do
      {:ok, user} ->
        render(conn, :admin_user, user: user)

      {:error, :cannot_change_self} ->
        conn
        |> put_status(:unprocessable_entity)
        |> render(:error, message: "You cannot change your own status")

      {:error, _} ->
        conn |> put_status(:not_found) |> render(:error, message: "No such user")
    end
  end

  def update_status(conn, _params) do
    conn
    |> put_status(:unprocessable_entity)
    |> render(:error, message: "is_active must be a boolean")
  end
end
