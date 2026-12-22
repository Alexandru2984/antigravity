defmodule NotificationService.Application do
  @moduledoc false
  use Application

  @impl true
  def start(_type, _args) do
    redis_url = Application.fetch_env!(:notification_service, :redis_url)

    children =
      [
        {Redix, {redis_url, [name: NotificationService.Redis]}},
        {Phoenix.PubSub, name: NotificationService.PubSub},
        NotificationServiceWeb.Endpoint
      ] ++ kafka_children()

    Supervisor.start_link(children, strategy: :one_for_one, name: NotificationService.Supervisor)
  end

  defp kafka_children do
    if Application.fetch_env!(:notification_service, :kafka?),
      do: [NotificationService.Kafka],
      else: []
  end
end
