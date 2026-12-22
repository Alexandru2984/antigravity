defmodule ChatServiceWeb.FallbackController do
  use Phoenix.Controller, formats: [:json]
  import Plug.Conn

  @errors %{
    not_found: {404, "Not found"},
    blocked: {403, "This user no longer accepts messages from you"},
    own_listing: {409, "You cannot write to yourself"},
    listing_unavailable: {409, "This listing is no longer available"},
    too_many: {429, "Too many messages, try again shortly"},
    unavailable: {503, "Try again shortly"}
  }

  def call(conn, {:error, %Ecto.Changeset{} = changeset}) do
    details = Ecto.Changeset.traverse_errors(changeset, &error_text/1)

    conn
    |> put_status(422)
    |> json(%{error: "invalid_message", message: "The message is invalid", details: details})
  end

  def call(conn, {:error, reason}) do
    {status, message} = Map.fetch!(@errors, reason)
    conn |> put_status(status) |> json(%{error: reason, message: message})
  end

  defp error_text({message, opts}) do
    Enum.reduce(opts, message, fn {key, value}, text ->
      String.replace(text, "%{#{key}}", to_string(value))
    end)
  end
end
