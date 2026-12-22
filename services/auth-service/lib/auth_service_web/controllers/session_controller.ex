defmodule AuthServiceWeb.SessionController do
  use AuthServiceWeb, :controller

  alias AuthService.Sessions

  def index(conn, _params) do
    {:ok, sessions} = Sessions.list(conn.assigns.current_user.id)

    json(conn, %{
      data: Enum.map(sessions, &Map.put(&1, :current, &1.id == conn.assigns.session_id))
    })
  end

  def delete(conn, %{"id" => id}) do
    case Sessions.revoke(conn.assigns.current_user.id, id) do
      :ok ->
        send_resp(conn, :no_content, "")

      {:error, :not_found} ->
        conn |> put_status(:not_found) |> json(%{error: "not_found", message: "No such session"})
    end
  end

  def delete_others(conn, _params) do
    Sessions.revoke_all(conn.assigns.current_user.id, except: conn.assigns.session_id)
    send_resp(conn, :no_content, "")
  end
end
