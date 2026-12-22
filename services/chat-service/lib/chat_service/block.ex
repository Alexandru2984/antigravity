defmodule ChatService.Block do
  @moduledoc "The blocked user can no longer write to the one who blocked them."
  use Ecto.Schema

  @primary_key false
  schema "blocks" do
    field(:blocker_id, Ecto.UUID, primary_key: true)
    field(:blocked_id, Ecto.UUID, primary_key: true)

    timestamps(inserted_at: :created_at, updated_at: false, type: :utc_datetime_usec)
  end
end
