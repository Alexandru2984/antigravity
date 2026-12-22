# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Back office' do
  let(:credentials) do
    ActionController::HttpAuthentication::Basic.encode_credentials('admin', 'test-password-for-specs')
  end

  def show(path, authorization = credentials)
    get path, headers: { 'Authorization' => authorization }
  end

  def pay(**attributes)
    Payment.create!(
      id: SecureRandom.uuid, user_id: SecureRandom.uuid, seller_id: SecureRandom.uuid,
      listing_id: SecureRandom.hex(12), listing_title: 'Bicicleta', amount_cents: 12_350,
      currency: 'RON', status: 'succeeded', created_at: Time.zone.local(2026, 5, 10), **attributes
    )
  end

  it 'asks for credentials on every page' do
    guess = ActionController::HttpAuthentication::Basic.encode_credentials('admin', 'admin')
    %w[/ /payments /payments.csv /profiles].each do |path|
      [nil, guess].each do |authorization|
        show(path, authorization)
        expect(response).to have_http_status(:unauthorized), path
      end
    end
  end

  it 'adds up the completed payments of a month' do
    pay
    pay(amount_cents: 50)
    pay(status: 'refunded', amount_cents: 999_900)
    pay(created_at: Time.zone.local(2026, 6, 1), amount_cents: 777_700)
    show('/payments?month=2026-05')
    expect(response.body).to include('124.00 RON', 'from 2 completed payments', '9,999.00 RON')
    expect(response.body).not_to include('7,777.00')

    show('/payments?month=2026-05&status=refunded')
    expect(response.body).not_to include('123.50 RON</td>')
  end

  it 'exports payments without letting titles run as formulas' do
    pay(listing_title: '=HYPERLINK("http://evil")')
    show('/payments.csv?month=2026-05')
    expect(response.media_type).to eq('text/csv')
    expect(CSV.parse(response.body, headers: true).first['listing_title']).to eq(%('=HYPERLINK("http://evil")))
  end

  it 'finds profiles and escapes what people wrote' do
    now = Time.zone.now
    Profile.create!(user_id: SecureRandom.uuid, display_name: '<b>Ana</b>', location: 'Cluj 100%', created_at: now)
    Profile.create!(user_id: SecureRandom.uuid, display_name: 'Ion', location: 'Iasi', created_at: now)
    show('/profiles?q=100%25')
    expect(response.body).to include('&lt;b&gt;Ana&lt;/b&gt;')
    expect(response.body).not_to include('Ion')
    show("/profiles?q=#{CGI.escape("' OR 1=1 --")}")
    expect(response.body).to include('Nobody found')
  end

  it 'survives odd parameters' do
    %w[/payments?month=x /payments?month[]=1 /payments?status=x&page=-1 /profiles?page=99999999999 /profiles?q[a]=b]
      .each do |path|
        show(path)
        expect(response).to have_http_status(:ok), path
      end
  end

  it 'reports its health without credentials' do
    %w[/health /health/ready].each do |path|
      get path
      expect(response.parsed_body['status']).to eq('ok')
    end
  end
end
