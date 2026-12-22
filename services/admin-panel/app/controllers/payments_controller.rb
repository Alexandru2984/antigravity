# frozen_string_literal: true

# Online payments by month, with totals and an export for accounting.
class PaymentsController < ApplicationController
  def index
    @month = month
    @status = params.permit(:status)[:status].presence_in(Payment::STATUSES)
    payments = Payment.in_month(@month).newest_first
    payments = payments.where(status: @status) if @status

    respond_to do |format|
      format.html { show(payments) }
      format.csv { send_data payments.to_csv, filename: "payments-#{@month.strftime('%Y-%m')}.csv" }
    end
  end

  private

  def show(payments)
    @totals = Payment.in_month(@month).totals
    @payments = paginate(payments)
  end

  def month
    Time.zone.strptime(params[:month].to_s, '%Y-%m')
  rescue ArgumentError
    Time.zone.now.beginning_of_month
  end
end
