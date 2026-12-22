# frozen_string_literal: true

# Every page asks for the operator's credentials.
class ApplicationController < ActionController::Base
  PER_PAGE = 50

  protect_from_forgery with: :exception

  http_basic_authenticate_with name: Rails.configuration.x.username,
                               password: Rails.configuration.x.password,
                               realm: 'PolyMarket'

  content_security_policy do |policy|
    policy.default_src :none
    policy.style_src :unsafe_inline
    policy.form_action :self
    policy.frame_ancestors :none
  end

  private

  def paginate(records)
    @page = params[:page].to_i.clamp(1, 10_000)
    found = records.limit(PER_PAGE + 1).offset((@page - 1) * PER_PAGE).to_a
    @more = found.size > PER_PAGE
    found.first(PER_PAGE)
  end
end
