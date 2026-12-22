# frozen_string_literal: true

# Used by the container health check, which has no credentials.
class HealthController < ActionController::API
  def show
    render json: { status: 'ok', service: 'admin-panel' }
  end

  def ready
    Payment.connection.select_value('SELECT 1')
    Profile.connection.select_value('SELECT 1')
    render json: { status: 'ok' }
  end
end
