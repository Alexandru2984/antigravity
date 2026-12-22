defmodule NotificationService.AccessTokenTest do
  use NotificationServiceWeb.NotificationCase

  alias NotificationService.AccessToken

  test "accepts only fresh access tokens signed by auth-service", %{
    private_key: key,
    user: user_id
  } do
    assert {:ok, ^user_id, _exp} = AccessToken.verify(jwt(key, %{"sub" => user_id}))

    other_key = :public_key.generate_key({:rsa, 2048, 65_537})
    expired = System.system_time(:second) - 1

    for {name, token} <- [
          expired: jwt(key, %{"sub" => user_id, "exp" => expired}),
          no_expiry: jwt(key, %{"sub" => user_id, "exp" => nil}),
          refresh: jwt(key, %{"sub" => user_id, "typ" => "refresh"}),
          other_issuer: jwt(key, %{"sub" => user_id, "iss" => "someone"}),
          other_key: jwt(other_key, %{"sub" => user_id}),
          no_algorithm: jwt(key, %{"sub" => user_id}, %{"alg" => "none"}),
          hmac: jwt(key, %{"sub" => user_id}, %{"alg" => "HS256"}),
          not_a_user: jwt(key, %{"sub" => "admin"}),
          garbage: "a.b.c",
          missing: nil
        ] do
      assert {name, AccessToken.verify(token)} == {name, :error}
    end
  end
end
