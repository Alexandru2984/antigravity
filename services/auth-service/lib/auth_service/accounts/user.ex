defmodule AuthService.Accounts.User do
  @moduledoc """
  A user account.

  Changesets are split by intent. Nothing a client sends may ever reach `roles`,
  `is_active` or `email_verified`; those only change through dedicated functions.
  """
  use Ecto.Schema
  import Ecto.Changeset
  import Ecto.Query, only: [from: 2]

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  # Passwords that satisfy the length rule but top every credential-stuffing list.
  @common_passwords ~w(
    password password1 password12 password123 passw0rd parola123 parola1234
    12345678 123456789 1234567890 11111111 00000000 87654321 qwertyuiop
    qwerty123 qwerty1234 1q2w3e4r 1qaz2wsx abcd1234 abc12345 iloveyou
    letmein1 welcome1 admin123 administrator changeme trustno1 sunshine
    princess football baseball superman steaua1986 dinamo1948 romania123
  )

  schema "users" do
    field(:email, :string)
    field(:password_hash, :string, redact: true)
    field(:password, :string, virtual: true, redact: true)
    field(:roles, {:array, :string}, default: ["user"])
    field(:is_active, :boolean, default: true)
    field(:email_verified, :boolean, default: false)
    field(:last_login_at, :utc_datetime)

    timestamps(type: :utc_datetime)
  end

  @type t :: %__MODULE__{}

  @doc "Self-service sign-up. Only the credentials are accepted."
  def registration_changeset(user, attrs) do
    user
    |> cast(attrs, [:email, :password])
    |> update_change(:email, &normalize_email/1)
    |> validate_required([:email, :password])
    |> validate_format(:email, ~r/^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: "invalid email format")
    |> validate_length(:email, max: 254)
    |> validate_password()
    |> unique_constraint(:email)
    |> put_password_hash()
  end

  def password_changeset(user, attrs) do
    user
    |> cast(attrs, [:password])
    |> validate_required([:password])
    |> validate_password()
    |> put_password_hash()
  end

  def status_changeset(user, is_active) when is_boolean(is_active) do
    change(user, is_active: is_active)
  end

  @doc "Everybody whose account has not been erased."
  def existing, do: from(u in __MODULE__, where: not like(u.email, "deleted-%@deleted.invalid"))

  @doc "Erases personal data while keeping the id other services refer to."
  def erasure_changeset(user) do
    change(user,
      email: "deleted-#{user.id}@deleted.invalid",
      password_hash: Bcrypt.hash_pwd_salt(AuthService.Token.generate_opaque()),
      is_active: false,
      email_verified: false,
      roles: []
    )
  end

  def normalize_email(email) when is_binary(email),
    do: email |> String.trim() |> String.downcase()

  def verify_password(%__MODULE__{password_hash: hash}, password) do
    Bcrypt.verify_pass(password, hash)
  end

  defp validate_password(changeset) do
    changeset
    |> validate_length(:password, min: 8)
    # bcrypt silently ignores everything past 72 bytes.
    |> validate_length(:password, max: 72, count: :bytes)
    |> validate_change(:password, fn :password, password ->
      lowered = String.downcase(password)

      if lowered in @common_passwords or lowered == get_field(changeset, :email) do
        [password: "is too easy to guess"]
      else
        []
      end
    end)
  end

  defp put_password_hash(%Ecto.Changeset{valid?: true, changes: %{password: pw}} = changeset) do
    put_change(changeset, :password_hash, Bcrypt.hash_pwd_salt(pw))
  end

  defp put_password_hash(changeset), do: changeset
end
