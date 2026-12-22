#include "ImageController.h"

#include <algorithm>
#include <cstdlib>
#include <string>
#include <string_view>
#include <uuid/uuid.h>

#include "Config.h"
#include "ImageKey.h"
#include "ImageProcessor.h"
#include "MinioClient.h"

namespace {
constexpr const char *kInternalServiceTokenHeader = "x-internal-service-token";

std::string envOr(const char *name, std::string fallback) {
    const char *value = std::getenv(name);
    return value != nullptr && value[0] != '\0' ? value : fallback;
}

std::string imageBucket() { return envOr("MINIO_BUCKET_IMAGES", "listings-images"); }

std::string newImageId() {
    uuid_t uuid;
    char out[37];
    uuid_generate_random(uuid);
    uuid_unparse_lower(uuid, out);
    return out;
}

drogon::HttpResponsePtr jsonError(const std::string &message, drogon::HttpStatusCode status) {
    Json::Value body;
    body["error"] = message;
    body["message"] = message;
    auto response = drogon::HttpResponse::newHttpJsonResponse(body);
    response->setStatusCode(status);
    return response;
}

bool constantTimeEquals(std::string_view left, std::string_view right) {
    size_t diff = left.size() ^ right.size();
    for (size_t i = 0; i < std::max(left.size(), right.size()); ++i) {
        const unsigned char a = i < left.size() ? static_cast<unsigned char>(left[i]) : 0;
        const unsigned char b = i < right.size() ? static_cast<unsigned char>(right[i]) : 0;
        diff |= a ^ b;
    }
    return diff == 0;
}

drogon::HttpResponsePtr validateInternalServiceToken(const drogon::HttpRequestPtr &req) {
    const auto expected = envOr("INTERNAL_SERVICE_TOKEN", "");
    if (expected.empty()) {
        LOG_ERROR << "INTERNAL_SERVICE_TOKEN is not configured";
        return jsonError("Service unavailable", drogon::k503ServiceUnavailable);
    }
    const auto &provided = req->getHeader(kInternalServiceTokenHeader);
    if (provided.empty() || !constantTimeEquals(provided, expected)) {
        return jsonError("Unauthorized", drogon::k401Unauthorized);
    }
    return nullptr;
}
}

void ImageController::health(const drogon::HttpRequestPtr &, Callback &&callback) {
    Json::Value body;
    body["status"] = "ok";
    body["service"] = "image-service";
    callback(drogon::HttpResponse::newHttpJsonResponse(body));
}

void ImageController::upload(const drogon::HttpRequestPtr &req, Callback &&callback) {
    if (auto authError = validateInternalServiceToken(req)) {
        callback(authError);
        return;
    }

    drogon::MultiPartParser form;
    if (form.parse(req) != 0 || form.getFiles().size() != 1) {
        callback(jsonError("Exactly one file is expected", drogon::k400BadRequest));
        return;
    }
    const auto content = form.getFiles()[0].fileContent();
    if (content.size() > maxUploadBytes()) {
        callback(jsonError("The file is too large", drogon::k413RequestEntityTooLarge));
        return;
    }

    try {
        const auto renditions = renderAll(content);
        const auto id = newImageId();
        const MinioClient storage;
        for (const auto &rendition : renditions) {
            storage.putObject(imageBucket(), id + rendition.suffix + ".webp", rendition.webp,
                              "image/webp");
        }

        const auto prefix = envOr("IMAGE_PUBLIC_PATH_PREFIX", "/api/v1/images") + "/" + id;
        Json::Value body;
        body["id"] = id + ".webp";
        body["key"] = id + ".webp";
        body["url"] = prefix + ".webp";
        body["medium"] = prefix + "_md.webp";
        body["thumbnail"] = prefix + "_sm.webp";
        body["width"] = renditions.front().width;
        body["height"] = renditions.front().height;
        body["size"] = Json::UInt64(renditions.front().webp.size());
        body["content_type"] = "image/webp";
        auto response = drogon::HttpResponse::newHttpJsonResponse(body);
        response->setStatusCode(drogon::k201Created);
        callback(response);
    } catch (const ImageTooLarge &) {
        callback(jsonError("The image exceeds 40 megapixels", drogon::k413RequestEntityTooLarge));
    } catch (const InvalidImage &error) {
        LOG_INFO << "Rejected upload: " << error.what();
        callback(jsonError("Only valid JPEG, PNG, WebP and AVIF images are accepted",
                           drogon::k415UnsupportedMediaType));
    } catch (const std::exception &error) {
        LOG_ERROR << "Upload failed: " << error.what();
        callback(jsonError("Image storage is unavailable", drogon::k503ServiceUnavailable));
    }
}

void ImageController::getImage(const drogon::HttpRequestPtr &req, Callback &&callback,
                               std::string key) {
    if (!isValidImageKey(key)) {
        callback(jsonError("Image not found", drogon::k404NotFound));
        return;
    }

    // Keys are never reused, so having any copy means having the right one.
    const std::string etag = "\"" + key + "\"";
    const auto addCacheHeaders = [&](const drogon::HttpResponsePtr &response) {
        response->addHeader("Cache-Control", "public, max-age=31536000, immutable");
        response->addHeader("ETag", etag);
    };
    if (req->getHeader("if-none-match") == etag) {
        auto response = drogon::HttpResponse::newHttpResponse();
        response->setStatusCode(drogon::k304NotModified);
        addCacheHeaders(response);
        callback(response);
        return;
    }

    try {
        auto body = MinioClient().getObject(imageBucket(), key);
        if (!body) {
            callback(jsonError("Image not found", drogon::k404NotFound));
            return;
        }
        auto response = drogon::HttpResponse::newHttpResponse();
        response->setBody(std::move(*body));
        response->setContentTypeCode(drogon::CT_IMAGE_WEBP);
        addCacheHeaders(response);
        callback(response);
    } catch (const std::exception &error) {
        LOG_ERROR << "Download failed: " << error.what();
        callback(jsonError("Image storage is unavailable", drogon::k503ServiceUnavailable));
    }
}
