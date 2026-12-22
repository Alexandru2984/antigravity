# frozen_string_literal: true

# Finds an account's public profile by name, place or id.
class ProfilesController < ApplicationController
  def index
    @query = params[:q].to_s.strip.first(100)
    profiles = @query.empty? ? Profile.all : Profile.matching(@query)
    @profiles = paginate(profiles.order(created_at: :desc, user_id: :desc))
  end
end
