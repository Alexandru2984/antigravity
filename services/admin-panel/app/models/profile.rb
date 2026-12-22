# frozen_string_literal: true

# A public profile, owned by profile-service.
class Profile < ProfilesRecord
  self.primary_key = :user_id

  scope :matching, lambda { |text|
    pattern = "%#{sanitize_sql_like(text)}%"
    where('display_name ILIKE :p OR location ILIKE :p OR user_id::text = :id', p: pattern, id: text.downcase)
  }
end
