// ============================================================
// PolyMarket — MongoDB Init
// Creates indexes and validation for listings collection
// ============================================================
db = db.getSiblingDB('polymarket');

// ── Listings Collection ─────────────────────────────────────
const listingValidator = {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['title', 'price', 'category', 'seller_id', 'status'],
      properties: {
        title:       { bsonType: 'string', minLength: 3, maxLength: 200 },
        description: { bsonType: 'string', maxLength: 5000 },
        price:       { bsonType: ['int', 'long'], minimum: 0 },
        currency:    { enum: ['RON', 'EUR', 'USD'] },
        negotiable:  { bsonType: 'bool' },
        condition:   { enum: ['new', 'used', 'refurbished', 'damaged'] },
        category:    { bsonType: 'string' },
        subcategory: { bsonType: 'string' },
        seller_id:   { bsonType: ['string', 'binData'] },  // UUID (binData) from listing-service; string for legacy seeds
        images:      {
          bsonType: 'array',
          items: {
            bsonType: 'object',
            required: ['url', 'key'],
            properties: {
              url:       { bsonType: 'string' },
              key:       { bsonType: 'string' },  // MinIO key
              thumbnail: { bsonType: 'string' },
              medium:    { bsonType: 'string' }
            }
          }
        },
        location: {
          bsonType: 'object',
          required: ['city', 'county'],
          properties: {
            city:      { bsonType: 'string' },
            county:    { bsonType: 'string' },
            coordinates: {
              bsonType: 'object',
              properties: {
                type:        { enum: ['Point'] },
                coordinates: { bsonType: 'array' }   // [lng, lat]
              }
            }
          }
        },
        attributes: { bsonType: 'object' },   // category-specific: mileage, rooms, etc.
        status:     { enum: ['draft', 'active', 'sold', 'expired', 'deleted'] },
        views:      { bsonType: ['int', 'long'], minimum: 0 },
        favorites_count: { bsonType: ['int', 'long'] },
        price_history:   { bsonType: 'array', maxItems: 20 },
        created_at: { bsonType: 'date' },
        updated_at: { bsonType: 'date' },
        expires_at: { bsonType: 'date' }
      }
    }
  }
};

if (db.getCollectionNames().includes('listings')) {
  db.runCommand({
    collMod: 'listings',
    validator: listingValidator.validator,
    validationLevel: 'strict',
    validationAction: 'error'
  });
} else {
  db.createCollection('listings', listingValidator);
}

// Indexes, and the favorites, offers, saved_searches and reports collections, are
// created by listing-service at startup. The category tree lives in its source.

print('PolyMarket MongoDB init complete.');
