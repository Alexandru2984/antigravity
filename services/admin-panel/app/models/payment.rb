# frozen_string_literal: true

# An online payment, owned by payment-service.
class Payment < ApplicationRecord
  STATUSES = %w[succeeded refunded pending failed].freeze
  EXPORTED = %w[id created_at status amount_cents currency listing_id listing_title user_id seller_id
                stripe_pi_id].freeze

  self.table_name = :transactions

  scope :in_month, ->(month) { where(created_at: month.all_month) }
  scope :newest_first, -> { order(created_at: :desc, id: :desc) }

  # Currency, number and sum of the completed payments.
  def self.totals
    where(status: 'succeeded').group(:currency).order(:currency)
                              .pluck(:currency, Arel.sql('COUNT(*)'), Arel.sql('SUM(amount_cents)'))
  end

  def self.to_csv
    CSV.generate do |file|
      file << EXPORTED
      pluck(*EXPORTED).each { |row| file << row.map { |value| csv_cell(value) } }
    end
  end

  # Titles are written by users: a leading = + - @ would run as a formula in Excel.
  def self.csv_cell(value)
    value.is_a?(String) && value.match?(/\A[=+\-@\t\r]/) ? "'#{value}" : value
  end
  private_class_method :csv_cell
end
