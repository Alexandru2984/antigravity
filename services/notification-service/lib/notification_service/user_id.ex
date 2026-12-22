defmodule NotificationService.UserId do
  @moduledoc false
  @uuid ~r/\A[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/

  def cast(value) when is_binary(value), do: if(value =~ @uuid, do: {:ok, value}, else: :error)
  def cast(_value), do: :error
end
