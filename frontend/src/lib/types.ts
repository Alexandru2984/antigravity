export type Currency = 'RON' | 'EUR' | 'USD';
export type Condition = 'new' | 'used' | 'refurbished' | 'damaged';
export type ListingStatus = 'draft' | 'active' | 'sold' | 'expired' | 'deleted';

export interface Page<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  has_next: boolean;
}

export interface Subcategory {
  slug: string;
  name: string;
}

export interface Category extends Subcategory {
  subcategories: Subcategory[];
  count: number;
}

export interface ListingImage {
  url: string;
  key: string;
  thumbnail: string;
  medium: string;
}

export interface Listing {
  id: string;
  title: string;
  description: string;
  price: number;
  currency: Currency;
  negotiable: boolean;
  condition: Condition | null;
  category: string;
  subcategory: string | null;
  seller_id: string;
  images: ListingImage[];
  location: { city: string; county: string; lat?: number; lng?: number };
  attributes: Record<string, string | number | boolean>;
  status: ListingStatus;
  views: number;
  favorites_count: number;
  price_history: { price: number; currency: Currency; at: string }[];
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export interface ListingSummary {
  id: string;
  title: string;
  price: number;
  currency: Currency;
  thumbnail: string | null;
  status: ListingStatus;
}

export interface Facet {
  value: string;
  count: number;
}

export interface SearchPage extends Page<Listing> {
  facets?: Partial<Record<'category' | 'subcategory' | 'condition' | 'county', Facet[]>>;
}

export interface SearchFilters {
  q?: string | null;
  category?: string | null;
  subcategory?: string | null;
  condition?: Condition | null;
  currency?: Currency | null;
  min_price?: number | null;
  max_price?: number | null;
  county?: string | null;
}

export interface SavedSearch {
  id: string;
  name: string;
  filters: SearchFilters;
  created_at: string;
}

export interface User {
  id: string;
  email: string;
  roles: string[];
  is_active: boolean;
  created_at: string;
}

export interface Profile {
  id: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  location: string | null;
  is_verified: boolean;
  has_phone: boolean;
  member_since: string;
}

export type OfferStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn' | 'closed';

export interface Offer {
  id: string;
  listing_id: string;
  listing: ListingSummary | null;
  seller_id: string;
  buyer_id: string;
  amount: number;
  currency: Currency;
  message: string | null;
  status: OfferStatus;
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read: boolean;
  created_at: string;
}

export interface Conversation {
  id: string;
  listing: { id: string; title: string; image: string | null };
  role: 'buyer' | 'seller';
  other_user_id: string;
  blocked: boolean;
  last_message: Message | null;
  unread: number;
  updated_at: string;
}

export interface Notification {
  id: string;
  type: string;
  data: Record<string, string | number | null>;
  created_at: string;
  read: boolean;
}

export interface Review {
  id: string;
  listing_id: string;
  listing_title: string;
  seller_id: string;
  reviewer_id: string;
  rating: number;
  body: string;
  created_at: string;
  reply: { body: string; created_at: string } | null;
}

export interface ReviewPage extends Page<Review> {
  summary: { average: number | null; count: number; distribution: Record<string, number> };
}

export interface Payment {
  id: string;
  listing_id: string;
  title: string;
  role: 'buyer' | 'seller';
  other_user_id: string;
  amount: number;
  currency: Currency;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  created_at: string;
}

export interface Flag {
  name: string;
  enabled: boolean;
  description: string | null;
  updated_at: string;
}
