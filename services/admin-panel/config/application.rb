# frozen_string_literal: true

require_relative 'boot'

require 'rails'
require 'action_controller/railtie'
require 'active_record/railtie'
require 'csv'

Bundler.require(*Rails.groups)

module AdminPanel
  # Read-only back office for operators. It is not reachable from the internet.
  class Application < Rails::Application
    config.load_defaults 8.0
    config.time_zone = 'Europe/Bucharest'

    # The panel never starts without a password of its own.
    config.x.username = ENV.fetch('ADMIN_PANEL_USERNAME', 'admin')
    config.x.password = ENV.fetch('ADMIN_PANEL_PASSWORD')
    raise 'ADMIN_PANEL_PASSWORD needs at least 16 characters' if config.x.password.length < 16
  end
end
