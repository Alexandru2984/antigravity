defmodule AuthServiceWeb.AuthFlowTest do
  use AuthServiceWeb.ConnCase, async: false

  alias AuthService.Accounts.User
  alias AuthService.RedisPool
  alias AuthService.Repo

  @password "correct horse battery"
  @cookie "pm_refresh"

  defp register(conn, extra \\ %{}) do
    email = unique_email()
    params = Map.merge(%{"email" => email, "password" => @password}, extra)
    {email, post(conn, "/auth/register", params)}
  end

  defp with_cookie(token) do
    build_conn() |> put_req_header("cookie", "#{@cookie}=#{token}")
  end

  defp with_token(token) do
    build_conn() |> put_req_header("authorization", "Bearer #{token}")
  end

  defp refresh_token(conn), do: conn.resp_cookies[@cookie].value

  defp make_admin(email) do
    User
    |> Repo.get_by!(email: email)
    |> Ecto.Changeset.change(roles: ["admin"])
    |> Repo.update!()
  end

  describe "register" do
    test "ignores privileged fields sent by the client", %{conn: conn} do
      {email, conn} =
        register(conn, %{"roles" => ["admin"], "is_active" => false, "email_verified" => true})

      assert %{"user" => %{"roles" => ["user"], "is_active" => true}} = json_response(conn, 201)
      user = Repo.get_by!(User, email: email)
      assert user.roles == ["user"]
      refute user.email_verified
    end

    test "keeps the refresh token out of the body and in a hardened cookie", %{conn: conn} do
      {_email, conn} = register(conn)

      refute Map.has_key?(json_response(conn, 201), "refresh_token")
      cookie = conn.resp_cookies[@cookie]
      assert cookie.http_only and cookie.secure
      assert cookie.same_site == "Strict"
      assert cookie.path == "/api/v1/auth"
    end

    test "normalises the address and refuses duplicates", %{conn: conn} do
      {email, _} = register(conn)
      params = %{"email" => "  #{String.upcase(email)} ", "password" => @password}

      assert %{"details" => %{"email" => ["has already been taken"]}} =
               build_conn() |> post("/auth/register", params) |> json_response(422)
    end

    test "refuses guessable, overlong and non-string passwords" do
      for password <- ["Password123", "short", String.duplicate("a", 73), 12_345_678, nil, %{}] do
        params = %{"email" => unique_email(), "password" => password}

        assert %{"details" => %{"password" => [_ | _]}} =
                 build_conn() |> post("/auth/register", params) |> json_response(422)
      end
    end
  end

  describe "login" do
    test "answers identically for an unknown account and a wrong password", %{conn: conn} do
      {email, _} = register(conn)
      attempt = &(build_conn() |> post("/auth/login", &1) |> json_response(401))

      assert attempt.(%{"email" => email, "password" => "wrong password"}) ==
               attempt.(%{"email" => unique_email(), "password" => "wrong password"})
    end

    test "survives malformed credentials" do
      for params <- [%{}, %{"email" => ["a"], "password" => %{}}, %{"email" => 1}] do
        assert build_conn() |> post("/auth/login", params) |> json_response(401)
      end
    end

    test "locks an account per address without locking its owner out", %{conn: conn} do
      {email, _} = register(conn)

      attempt = fn ip, password ->
        build_conn()
        |> put_req_header("x-forwarded-for", ip)
        |> post("/auth/login", %{"email" => email, "password" => password})
      end

      for _ <- 1..8, do: assert(attempt.("203.0.113.1", "wrong password").status == 401)

      blocked = attempt.("203.0.113.1", @password)
      assert blocked.status == 429
      assert get_resp_header(blocked, "retry-after") == ["900"]
      assert attempt.("198.51.100.7", @password).status == 200
    end

    test "refuses disabled accounts only after the right password", %{conn: conn} do
      {email, _} = register(conn)
      User |> Repo.get_by!(email: email) |> User.status_changeset(false) |> Repo.update!()

      login = &(build_conn() |> post("/auth/login", %{"email" => email, "password" => &1}))
      assert login.("wrong password").status == 401
      assert login.(@password).status == 403
    end
  end

  describe "refresh" do
    test "rotates the token and stores only its hash", %{conn: conn} do
      {_email, conn} = register(conn)
      first = refresh_token(conn)
      [id, secret] = String.split(first, ".")

      {:ok, stored} = RedisPool.command(["HGETALL", "session:#{id}"])
      refute Enum.any?(stored, &String.contains?(&1, secret))

      rotated = first |> with_cookie() |> post("/auth/refresh")
      assert %{"access_token" => _} = json_response(rotated, 200)
      assert refresh_token(rotated) != first
    end

    test "replaying a rotated token after the grace period kills the session", %{conn: conn} do
      {_email, conn} = register(conn)
      stolen = refresh_token(conn)
      current = stolen |> with_cookie() |> post("/auth/refresh") |> refresh_token()

      [id, _] = String.split(stolen, ".")
      {:ok, _} = RedisPool.command(["HSET", "session:#{id}", "rotated_at", "0"])

      assert stolen |> with_cookie() |> post("/auth/refresh") |> json_response(401)
      assert current |> with_cookie() |> post("/auth/refresh") |> json_response(401)
    end

    test "concurrent refreshes hand out exactly one new refresh token", %{conn: conn} do
      {_email, conn} = register(conn)
      token = refresh_token(conn)

      results =
        1..10
        |> Task.async_stream(fn _ -> AuthService.Sessions.rotate(token) end, max_concurrency: 10)
        |> Enum.map(fn {:ok, {:ok, session}} -> session.refresh_token end)

      assert Enum.count(results, & &1) == 1
    end

    test "stops working once the account is disabled", %{conn: conn} do
      {email, conn} = register(conn)
      User |> Repo.get_by!(email: email) |> User.status_changeset(false) |> Repo.update!()

      assert conn
             |> refresh_token()
             |> with_cookie()
             |> post("/auth/refresh")
             |> json_response(401)
    end

    test "rejects garbage" do
      for token <- ["", "x", "a.b", Ecto.UUID.generate() <> "." <> String.duplicate("0", 64)] do
        assert token |> with_cookie() |> post("/auth/refresh") |> json_response(401)
      end

      assert build_conn() |> post("/auth/refresh") |> json_response(401)
    end
  end

  describe "sessions" do
    test "logout ends the session", %{conn: conn} do
      {_email, conn} = register(conn)
      token = refresh_token(conn)

      assert token |> with_cookie() |> post("/auth/logout") |> response(204)
      assert token |> with_cookie() |> post("/auth/refresh") |> json_response(401)
    end

    test "one user cannot see or revoke the sessions of another", %{conn: conn} do
      {_, alice} = register(conn)
      {_, mallory} = register(build_conn())
      mallory_token = json_response(mallory, 201)["access_token"]
      [alice_session, _] = alice |> refresh_token() |> String.split(".")

      assert mallory_token
             |> with_token()
             |> delete("/auth/sessions/#{alice_session}")
             |> json_response(404)

      %{"data" => sessions} =
        mallory_token |> with_token() |> get("/auth/sessions") |> json_response(200)

      assert [%{"current" => true}] = sessions

      assert alice
             |> refresh_token()
             |> with_cookie()
             |> post("/auth/refresh")
             |> json_response(200)
    end
  end

  describe "account" do
    test "changing the password signs out other devices only", %{conn: conn} do
      {email, conn} = register(conn)
      token = json_response(conn, 201)["access_token"]
      other = build_conn() |> post("/auth/login", %{"email" => email, "password" => @password})

      change = fn current ->
        token
        |> with_token()
        |> put("/auth/password", %{
          "current_password" => current,
          "new_password" => "another good one"
        })
      end

      assert change.("not my password").status == 422
      assert change.(@password).status == 204

      assert other
             |> refresh_token()
             |> with_cookie()
             |> post("/auth/refresh")
             |> json_response(401)

      assert conn
             |> refresh_token()
             |> with_cookie()
             |> post("/auth/refresh")
             |> json_response(200)
    end

    test "deleting the account erases the address and every session", %{conn: conn} do
      {email, conn} = register(conn)
      %{"access_token" => token, "user" => %{"id" => id}} = json_response(conn, 201)

      assert token
             |> with_token()
             |> delete("/auth/me", %{"password" => "nope"})
             |> json_response(422)

      assert token
             |> with_token()
             |> delete("/auth/me", %{"password" => @password})
             |> response(204)

      refute Repo.get_by(User, email: email)
      assert %User{is_active: false, roles: []} = Repo.get!(User, id)
      assert token |> with_token() |> get("/auth/me") |> json_response(401)

      assert conn
             |> refresh_token()
             |> with_cookie()
             |> post("/auth/refresh")
             |> json_response(401)
    end
  end

  describe "admin" do
    test "is closed to regular users", %{conn: conn} do
      {_email, conn} = register(conn)
      token = json_response(conn, 201)["access_token"]

      assert token |> with_token() |> get("/auth/admin/users") |> json_response(403)
      assert build_conn() |> get("/auth/admin/users") |> json_response(401)
    end

    test "does not see or revive erased accounts", %{conn: conn} do
      {admin_email, admin} = register(conn)
      make_admin(admin_email)
      token = json_response(admin, 201)["access_token"]
      {_email, user} = register(build_conn())
      %{"access_token" => user_token, "user" => %{"id" => id}} = json_response(user, 201)
      user_token |> with_token() |> delete("/auth/me", %{"password" => @password})

      %{"data" => users} = token |> with_token() |> get("/auth/admin/users") |> json_response(200)
      refute Enum.any?(users, &(&1["id"] == id))

      assert token
             |> with_token()
             |> put("/auth/admin/users/#{id}/status", %{"is_active" => true})
             |> json_response(404)
    end

    test "can find and suspend users, but not lock itself out", %{conn: conn} do
      {admin_email, admin} = register(conn)
      {user_email, user} = register(build_conn())
      admin_id = make_admin(admin_email).id
      token = json_response(admin, 201)["access_token"]
      user_id = json_response(user, 201)["user"]["id"]

      assert %{"data" => [%{"id" => ^user_id}], "total" => 1} =
               token
               |> with_token()
               |> get("/auth/admin/users", %{"q" => user_email})
               |> json_response(200)

      # LIKE wildcards are data, not syntax.
      assert %{"total" => 0} =
               token
               |> with_token()
               |> get("/auth/admin/users", %{"q" => "%_%_%"})
               |> json_response(200)

      suspend = fn id ->
        token |> with_token() |> put("/auth/admin/users/#{id}/status", %{"is_active" => false})
      end

      assert %{"is_active" => false} = json_response(suspend.(user_id), 200)
      assert json_response(suspend.(admin_id), 422)
      assert json_response(suspend.("not-a-uuid"), 404)

      assert user
             |> refresh_token()
             |> with_cookie()
             |> post("/auth/refresh")
             |> json_response(401)
    end
  end

  test "access tokens carry what the gateway pins", %{conn: conn} do
    {_email, conn} = register(conn)
    body = json_response(conn, 201)

    [header, claims] =
      body["access_token"]
      |> String.split(".")
      |> Enum.take(2)
      |> Enum.map(&(&1 |> Base.url_decode64!(padding: false) |> Jason.decode!()))

    assert header["alg"] == "RS256"
    assert claims["iss"] == "polymarket"
    assert claims["typ"] == "access"
    assert claims["exp"] - claims["iat"] == 900
    assert body["expires_in"] == 900
  end
end
