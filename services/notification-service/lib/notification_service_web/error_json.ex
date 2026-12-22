defmodule NotificationServiceWeb.ErrorJSON do
  def render(template, _assigns) do
    message = Phoenix.Controller.status_message_from_template(template)
    %{error: String.replace(String.downcase(message), " ", "_"), message: message}
  end
end
