use bson::{doc, Bson};
use chrono::Utc;
use futures::TryStreamExt;
use uuid::Uuid;

use super::{parse_id, uuid_bson, Repo};
use crate::{
    error::{AppError, Result},
    models::{Listing, SavedSearch, SavedSearchInput},
};

const MAX_SAVED_SEARCHES: u64 = 20;
const MAX_MATCHES: i64 = 1000;

/// Lower-cases and strips Romanian diacritics, so "masina" finds "Mașină".
fn fold(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'ă' | 'â' => 'a',
            'î' => 'i',
            'ș' | 'ş' => 's',
            'ț' | 'ţ' => 't',
            other => other,
        })
        .collect()
}

fn text_matches(query: Option<&str>, listing: &Listing) -> bool {
    let Some(query) = query else { return true };
    let haystack = fold(&format!("{} {}", listing.title, listing.description));
    fold(query)
        .split_whitespace()
        .all(|word| haystack.contains(word))
}

impl Repo {
    pub async fn create_saved_search(
        &self,
        user_id: Uuid,
        input: SavedSearchInput,
    ) -> Result<SavedSearch> {
        let mine = doc! { "user_id": uuid_bson(user_id) };
        if self.saved_searches.count_documents(mine).await? >= MAX_SAVED_SEARCHES {
            return Err(AppError::invalid("You can save at most 20 searches"));
        }

        let mut filters = input.filters;
        let non_empty = |text: Option<String>| text.filter(|t| !t.trim().is_empty());
        filters.q = non_empty(filters.q);
        filters.category = non_empty(filters.category);
        filters.subcategory = non_empty(filters.subcategory);
        filters.county = non_empty(filters.county);
        // Same rule as browsing: a price bound only means something in a currency.
        if filters.min_price.is_some() || filters.max_price.is_some() {
            filters.currency = Some(filters.currency.unwrap_or_default());
        }

        let mut search = SavedSearch {
            id: None,
            user_id,
            name: input.name.trim().to_string(),
            filters,
            created_at: Utc::now(),
        };
        let result = self.saved_searches.insert_one(&search).await?;
        search.id = result.inserted_id.as_object_id();
        Ok(search)
    }

    pub async fn saved_searches(&self, user_id: Uuid) -> Result<Vec<SavedSearch>> {
        Ok(self
            .saved_searches
            .find(doc! { "user_id": uuid_bson(user_id) })
            .sort(doc! { "created_at": -1 })
            .await?
            .try_collect()
            .await?)
    }

    pub async fn delete_saved_search(&self, user_id: Uuid, id: &str) -> Result<()> {
        let result = self
            .saved_searches
            .delete_one(doc! { "_id": parse_id(id)?, "user_id": uuid_bson(user_id) })
            .await?;
        if result.deleted_count == 0 {
            return Err(AppError::NotFound);
        }
        Ok(())
    }

    /// Saved searches of other users that a new listing satisfies.
    pub async fn searches_matching(&self, listing: &Listing) -> Result<Vec<SavedSearch>> {
        let any_or = |value: Option<&str>| match value {
            Some(value) => doc! { "$in": [Bson::Null, value] },
            None => doc! { "$eq": Bson::Null },
        };
        let candidates: Vec<SavedSearch> = self
            .saved_searches
            .find(doc! {
                "user_id": { "$ne": uuid_bson(listing.seller_id) },
                "filters.category": any_or(Some(&listing.category)),
                "filters.subcategory": any_or(listing.subcategory.as_deref()),
                "filters.condition": any_or(listing.condition.map(|c| c.as_str())),
                "filters.currency": any_or(Some(listing.currency.as_str())),
                "filters.county": any_or(Some(&listing.location.county)),
                "$and": [
                    { "$or": [{ "filters.min_price": null }, { "filters.min_price": { "$lte": listing.price } }] },
                    { "$or": [{ "filters.max_price": null }, { "filters.max_price": { "$gte": listing.price } }] },
                ],
            })
            .limit(MAX_MATCHES)
            .await?
            .try_collect()
            .await?;

        Ok(candidates
            .into_iter()
            .filter(|search| text_matches(search.filters.q.as_deref(), listing))
            .collect())
    }

    pub async fn erase_saved_searches_of(&self, user_id: Uuid) -> Result<()> {
        self.saved_searches
            .delete_many(doc! { "user_id": uuid_bson(user_id) })
            .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::fold;

    #[test]
    fn folds_case_and_diacritics() {
        assert_eq!(fold("Mașină ȚARĂ în Întâi"), "masina tara in intai");
        assert_eq!(fold("Maşină"), fold("mașină"));
    }
}
