# frozen_string_literal: true

# These tables belong to other services, so nothing here may change them.
class ApplicationRecord < ActiveRecord::Base
  primary_abstract_class

  def readonly?
    !Rails.env.test?
  end
end
