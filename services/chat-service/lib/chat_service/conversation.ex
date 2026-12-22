defmodule ChatService.Conversation do
  @moduledoc "A private exchange between a buyer and the seller of one listing."
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "conversations" do
    field(:listing_id, :string)
    # Copied when the conversation starts, so it stays readable once the listing is gone.
    field(:listing_title, :string)
    field(:listing_image, :string)
    field(:buyer_id, Ecto.UUID)
    field(:seller_id, Ecto.UUID)

    timestamps(inserted_at: :created_at, type: :utc_datetime_usec)
  end

  def other_party(%__MODULE__{buyer_id: me} = conversation, me), do: conversation.seller_id
  def other_party(%__MODULE__{seller_id: me} = conversation, me), do: conversation.buyer_id
end
