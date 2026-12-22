use bson::{doc, oid::ObjectId};
use chrono::Utc;
use futures::TryStreamExt;
use uuid::Uuid;

use super::{parse_id, uuid_bson, Repo};
use crate::{
    error::{AppError, Result},
    models::{Paging, Report, ReportInput, ReportStatus},
};

impl Repo {
    /// Reporting the same listing again is accepted silently and changes nothing.
    pub async fn create_report(
        &self,
        listing_id: ObjectId,
        reporter_id: Uuid,
        input: ReportInput,
    ) -> Result<()> {
        let report = Report {
            id: None,
            listing_id,
            reporter_id,
            reason: input.reason,
            details: input.details.filter(|text| !text.trim().is_empty()),
            status: ReportStatus::Open,
            resolved_by: None,
            created_at: Utc::now(),
        };
        match self.reports.insert_one(report).await {
            Ok(_) => Ok(()),
            Err(error) if AppError::is_duplicate_key(&error) => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    pub async fn open_reports(&self, paging: Paging) -> Result<(Vec<Report>, u64)> {
        let filter = doc! { "status": "open" };
        let total = self.reports.count_documents(filter.clone()).await?;
        let reports = self
            .reports
            .find(filter)
            .sort(doc! { "created_at": 1 })
            .skip(paging.skip())
            .limit(paging.limit as i64)
            .await?
            .try_collect()
            .await?;
        Ok((reports, total))
    }

    pub async fn find_open_report(&self, id: &str) -> Result<Report> {
        self.reports
            .find_one(doc! { "_id": parse_id(id)?, "status": "open" })
            .await?
            .ok_or(AppError::NotFound)
    }

    pub async fn dismiss_report(&self, id: ObjectId, admin: Uuid) -> Result<()> {
        self.resolve_reports(doc! { "_id": id }, "dismissed", admin)
            .await
    }

    /// Removing a listing settles every open report about it.
    pub async fn resolve_reports_of(&self, listing_id: ObjectId, admin: Uuid) -> Result<()> {
        self.resolve_reports(doc! { "listing_id": listing_id }, "removed", admin)
            .await
    }

    async fn resolve_reports(
        &self,
        mut filter: bson::Document,
        status: &str,
        admin: Uuid,
    ) -> Result<()> {
        filter.insert("status", "open");
        self.reports
            .update_many(
                filter,
                doc! { "$set": { "status": status, "resolved_by": uuid_bson(admin) } },
            )
            .await?;
        Ok(())
    }
}
