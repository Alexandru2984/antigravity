use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Not found")]
    NotFound,
    #[error("Authentication required")]
    Unauthorized,
    #[error("Forbidden")]
    Forbidden,
    #[error("{0}")]
    Validation(String),
    #[error("{0}")]
    Conflict(String),
    #[error("MongoDB error: {0}")]
    Mongo(#[from] mongodb::error::Error),
    #[error("Internal error: {0}")]
    Internal(#[from] anyhow::Error),
}

impl AppError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::Validation(message.into())
    }

    /// True when a unique index rejected the write.
    pub fn is_duplicate_key(error: &mongodb::error::Error) -> bool {
        use mongodb::error::{ErrorKind, WriteFailure};
        matches!(
            error.kind.as_ref(),
            ErrorKind::Write(WriteFailure::WriteError(e)) if e.code == 11000
        )
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let status = match &self {
            AppError::NotFound => StatusCode::NOT_FOUND,
            AppError::Unauthorized => StatusCode::UNAUTHORIZED,
            AppError::Forbidden => StatusCode::FORBIDDEN,
            AppError::Validation(_) => StatusCode::UNPROCESSABLE_ENTITY,
            AppError::Conflict(_) => StatusCode::CONFLICT,
            AppError::Mongo(_) | AppError::Internal(_) => {
                // The client only sees a generic message, so log the cause here.
                tracing::error!(error = ?self, "request failed with internal error");
                let body = json!({ "error": "Internal error", "message": "Internal error" });
                return (StatusCode::INTERNAL_SERVER_ERROR, Json(body)).into_response();
            }
        };

        let message = self.to_string();
        (
            status,
            Json(json!({ "error": message, "message": message })),
        )
            .into_response()
    }
}

pub type Result<T> = std::result::Result<T, AppError>;
