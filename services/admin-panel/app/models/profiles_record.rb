# frozen_string_literal: true

# Base of the models kept in profile-service's database.
class ProfilesRecord < ApplicationRecord
  self.abstract_class = true

  connects_to database: { writing: :profiles, reading: :profiles }
end
