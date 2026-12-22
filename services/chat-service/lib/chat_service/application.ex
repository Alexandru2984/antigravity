defmodule ChatService.Application do
  @moduledoc false
  use Application

  @impl true
  def start(_type, _args) do
    children =
      [ChatService.Repo, {Phoenix.PubSub, name: ChatService.PubSub}] ++
        kafka_children() ++ [ChatServiceWeb.Endpoint]

    Supervisor.start_link(children, strategy: :one_for_one, name: ChatService.Supervisor)
  end

  defp kafka_children do
    if Application.fetch_env!(:chat_service, :kafka?), do: [ChatService.Kafka], else: []
  end
end
