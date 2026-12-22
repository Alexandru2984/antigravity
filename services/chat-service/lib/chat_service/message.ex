defmodule ChatService.Message do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @max_length 4000

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "messages" do
    field(:conversation_id, Ecto.UUID)
    field(:sender_id, Ecto.UUID)
    field(:body, :string, source: :content)
    field(:is_read, :boolean, default: false)

    timestamps(inserted_at: :created_at, updated_at: false, type: :utc_datetime_usec)
  end

  def changeset(message, attrs) do
    message
    |> cast(attrs, [:body])
    |> update_change(:body, &String.trim/1)
    |> validate_required([:body])
    |> validate_length(:body, max: @max_length)
    |> validate_change(:body, fn :body, body ->
      if String.contains?(body, <<0>>), do: [body: "is invalid"], else: []
    end)
  end
end
