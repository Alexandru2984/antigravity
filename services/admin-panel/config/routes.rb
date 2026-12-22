# frozen_string_literal: true

Rails.application.routes.draw do
  root 'payments#index'
  resources :payments, only: :index
  resources :profiles, only: :index

  get '/health', to: 'health#show'
  get '/health/ready', to: 'health#ready'
end
