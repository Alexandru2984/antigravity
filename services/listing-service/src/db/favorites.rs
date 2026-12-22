use bson::{doc, oid::ObjectId};
use chrono::Utc;
use futures::TryStreamExt;
use uuid::Uuid;

use super::{uuid_bson, Repo};
use crate::{
    error::{AppError, Result},
    models::{Favorite, Listing, Paging},
};

const MAX_FAVORITES: u64 = 500;

impl Repo {
    /// Adding the same listing twice is not an error, and counts once.
    pub async fn add_favorite(&self, user_id: Uuid, listing_id: ObjectId) -> Result<()> {
        let mine = doc! { "user_id": uuid_bson(user_id) };
        if self.favorites.count_documents(mine).await? >= MAX_FAVORITES {
            return Err(AppError::invalid("You have reached the limit of favorites"));
        }

        let favorite = Favorite {
            user_id,
            listing_id,
            created_at: Utc::now(),
        };
        match self.favorites.insert_one(favorite).await {
            Ok(_) => self.add_to_favorites_count(listing_id, 1).await,
            Err(error) if AppError::is_duplicate_key(&error) => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    pub async fn remove_favorite(&self, user_id: Uuid, listing_id: ObjectId) -> Result<()> {
        let result = self
            .favorites
            .delete_one(doc! { "user_id": uuid_bson(user_id), "listing_id": listing_id })
            .await?;
        if result.deleted_count > 0 {
            self.add_to_favorites_count(listing_id, -1).await?;
        }
        Ok(())
    }

    pub async fn favorite_ids(&self, user_id: Uuid) -> Result<Vec<ObjectId>> {
        let favorites: Vec<Favorite> = self
            .favorites
            .find(doc! { "user_id": uuid_bson(user_id) })
            .sort(doc! { "created_at": -1 })
            .await?
            .try_collect()
            .await?;
        Ok(favorites.into_iter().map(|f| f.listing_id).collect())
    }

    /// Favorites in the order they were added, skipping listings that are gone.
    pub async fn favorites(&self, user_id: Uuid, paging: Paging) -> Result<(Vec<Listing>, u64)> {
        let ids = self.favorite_ids(user_id).await?;
        let total = ids.len() as u64;
        let page: Vec<ObjectId> = ids
            .into_iter()
            .skip(paging.skip() as usize)
            .take(paging.limit as usize)
            .collect();
        let mut found = self.listings_by_id(page.iter().copied()).await?;
        let listings = page
            .iter()
            .filter_map(|id| found.remove(id))
            .filter(|listing| listing.status != crate::models::ListingStatus::Deleted)
            .collect();
        Ok((listings, total))
    }

    pub async fn users_who_favorited(&self, listing_id: ObjectId) -> Result<Vec<Uuid>> {
        let favorites: Vec<Favorite> = self
            .favorites
            .find(doc! { "listing_id": listing_id })
            .limit(1000)
            .await?
            .try_collect()
            .await?;
        Ok(favorites.into_iter().map(|f| f.user_id).collect())
    }

    pub async fn erase_favorites_of(&self, user_id: Uuid) -> Result<()> {
        for listing_id in self.favorite_ids(user_id).await? {
            self.remove_favorite(user_id, listing_id).await?;
        }
        Ok(())
    }
}
