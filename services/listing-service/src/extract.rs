//! Request extractors that enforce the trust boundary with the API gateway.

use axum::{
    async_trait,
    extract::{rejection::JsonRejection, FromRequest, FromRequestParts, Request},
    http::{request::Parts, HeaderMap},
    Json,
};
use serde::de::DeserializeOwned;
use uuid::Uuid;
use validator::Validate;

use crate::{
    error::{AppError, Result},
    AppState,
};

const INTERNAL_SERVICE_TOKEN_HEADER: &str = "x-internal-service-token";

/// Proves the request came through the gateway or from another service.
pub struct Internal;

/// The authenticated user, as verified by the gateway.
#[derive(Debug, Clone, Copy)]
pub struct Caller {
    pub id: Uuid,
    pub is_admin: bool,
}

/// Like [`Caller`], for public routes that merely behave better when signed in.
pub struct MaybeCaller(pub Option<Caller>);

/// Like [`Caller`], but rejects everybody who is not an administrator.
pub struct Admin(pub Caller);

/// A JSON body that has passed its `validator` rules.
pub struct ValidJson<T>(pub T);

fn constant_time_eq(left: &str, right: &str) -> bool {
    let (left, right) = (left.as_bytes(), right.as_bytes());
    let mut diff = left.len() ^ right.len();

    for index in 0..left.len().max(right.len()) {
        let left_byte = left.get(index).copied().unwrap_or(0);
        let right_byte = right.get(index).copied().unwrap_or(0);
        diff |= usize::from(left_byte ^ right_byte);
    }

    diff == 0
}

fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

fn has_admin_role(headers: &HeaderMap) -> bool {
    header(headers, "x-user-roles").is_some_and(|roles| {
        roles
            .split(',')
            .any(|role| role.trim().eq_ignore_ascii_case("admin"))
    })
}

#[async_trait]
impl FromRequestParts<AppState> for Internal {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self> {
        match header(&parts.headers, INTERNAL_SERVICE_TOKEN_HEADER) {
            Some(token) if constant_time_eq(token, &state.internal_service_token) => Ok(Internal),
            _ => Err(AppError::Forbidden),
        }
    }
}

#[async_trait]
impl FromRequestParts<AppState> for Caller {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self> {
        Internal::from_request_parts(parts, state).await?;
        let id = header(&parts.headers, "x-user-id")
            .and_then(|value| value.parse().ok())
            .ok_or(AppError::Unauthorized)?;

        Ok(Caller {
            id,
            is_admin: has_admin_role(&parts.headers),
        })
    }
}

#[async_trait]
impl FromRequestParts<AppState> for MaybeCaller {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> std::result::Result<Self, Self::Rejection> {
        Ok(MaybeCaller(
            Caller::from_request_parts(parts, state).await.ok(),
        ))
    }
}

#[async_trait]
impl FromRequestParts<AppState> for Admin {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self> {
        let caller = Caller::from_request_parts(parts, state).await?;
        if caller.is_admin {
            Ok(Admin(caller))
        } else {
            Err(AppError::Forbidden)
        }
    }
}

#[async_trait]
impl<T> FromRequest<AppState> for ValidJson<T>
where
    T: DeserializeOwned + Validate,
{
    type Rejection = AppError;

    async fn from_request(request: Request, state: &AppState) -> Result<Self> {
        let Json(value) = Json::<T>::from_request(request, state)
            .await
            .map_err(|rejection: JsonRejection| AppError::Validation(rejection.body_text()))?;
        value
            .validate()
            .map_err(|errors| AppError::Validation(errors.to_string()))?;
        Ok(ValidJson(value))
    }
}

#[cfg(test)]
mod tests {
    use super::{constant_time_eq, has_admin_role};
    use axum::http::{HeaderMap, HeaderValue};

    fn roles_header(roles: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert("x-user-roles", HeaderValue::from_str(roles).unwrap());
        headers
    }

    #[test]
    fn admin_role_requires_exact_csv_match() {
        assert!(has_admin_role(&roles_header("user,admin")));
        assert!(has_admin_role(&roles_header("seller, admin ")));
        assert!(has_admin_role(&roles_header("ADMIN")));

        assert!(!has_admin_role(&roles_header("notadmin")));
        assert!(!has_admin_role(&roles_header("superadministrator")));
        assert!(!has_admin_role(&roles_header("user,admin-assistant")));
        assert!(!has_admin_role(&HeaderMap::new()));
    }

    #[test]
    fn internal_token_comparison_checks_full_value() {
        assert!(constant_time_eq("internal-token", "internal-token"));
        assert!(!constant_time_eq("internal-token", "internal"));
        assert!(!constant_time_eq("internal", "internal-token"));
        assert!(!constant_time_eq("internal-token", "internal-tokem"));
    }
}
