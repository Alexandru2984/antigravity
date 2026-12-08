# frozen_string_literal: true

# Base controller with CSRF protection enabled.
class ApplicationController < ActionController::Base
  protect_from_forgery with: :exception
end
