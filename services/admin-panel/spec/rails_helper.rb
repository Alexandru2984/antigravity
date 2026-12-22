# frozen_string_literal: true

ENV['RAILS_ENV'] ||= 'test'
ENV['ADMIN_PANEL_PASSWORD'] ||= 'test-password-for-specs'

require File.expand_path('../config/environment', __dir__)
require 'rspec/rails'

# Creates the tables from the schema that every installation uses.
schema = File.read(File.expand_path('../../../infra/db/postgres/init.sql', __dir__))
{ Payment => 'payments', Profile => 'profiles' }.each do |model, database|
  sql = schema.split("\\c polymarket_#{database};").last.split(/^SELECT 'CREATE DATABASE/).first
  model.connection.execute(sql)
end

RSpec.configure do |config|
  config.fixture_paths = []
  config.use_transactional_fixtures = true
  config.infer_spec_type_from_file_location!
  config.filter_rails_from_backtrace!
end
