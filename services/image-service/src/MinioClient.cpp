#include "MinioClient.h"

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <curl/curl.h>
#include <memory>
#include <stdexcept>

namespace {
constexpr size_t kMaxDownloadBytes = 32 * 1024 * 1024;

size_t readUpload(char *buffer, size_t size, size_t count, void *userdata) {
    auto *remaining = static_cast<std::string_view *>(userdata);
    const size_t bytes = std::min(size * count, remaining->size());
    std::memcpy(buffer, remaining->data(), bytes);
    remaining->remove_prefix(bytes);
    return bytes;
}

size_t writeDownload(char *data, size_t size, size_t count, void *userdata) {
    auto *body = static_cast<std::string *>(userdata);
    const size_t bytes = size * count;
    if (body->size() + bytes > kMaxDownloadBytes) return 0;  // makes curl fail
    body->append(data, bytes);
    return bytes;
}

size_t discard(char *, size_t size, size_t count, void *) { return size * count; }

std::string requireEnv(const char *name) {
    const char *value = std::getenv(name);
    if (value == nullptr || value[0] == '\0') {
        throw std::runtime_error(std::string(name) + " is required");
    }
    return value;
}

using Curl = std::unique_ptr<CURL, decltype(&curl_easy_cleanup)>;

Curl request(const std::string &url, const std::string &credentials) {
    Curl curl(curl_easy_init(), curl_easy_cleanup);
    if (!curl) throw std::runtime_error("curl_easy_init failed");
    curl_easy_setopt(curl.get(), CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl.get(), CURLOPT_PATH_AS_IS, 1L);
    curl_easy_setopt(curl.get(), CURLOPT_PROTOCOLS_STR, "http,https");
    curl_easy_setopt(curl.get(), CURLOPT_USERPWD, credentials.c_str());
    curl_easy_setopt(curl.get(), CURLOPT_AWS_SIGV4, "aws:amz:us-east-1:s3");
    curl_easy_setopt(curl.get(), CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(curl.get(), CURLOPT_CONNECTTIMEOUT, 3L);
    curl_easy_setopt(curl.get(), CURLOPT_TIMEOUT, 20L);
    return curl;
}

long perform(const Curl &curl) {
    if (const CURLcode result = curl_easy_perform(curl.get()); result != CURLE_OK) {
        throw std::runtime_error(std::string("storage request failed: ") +
                                 curl_easy_strerror(result));
    }
    long status = 0;
    curl_easy_getinfo(curl.get(), CURLINFO_RESPONSE_CODE, &status);
    return status;
}
}

MinioClient::MinioClient() {
    const char *endpoint = std::getenv("MINIO_ENDPOINT");
    _endpoint = endpoint != nullptr ? endpoint : "http://minio:9000";
    _credentials = requireEnv("MINIO_ACCESS_KEY") + ":" + requireEnv("MINIO_SECRET_KEY");
}

void MinioClient::putObject(const std::string &bucket, const std::string &key,
                            std::string_view data, const std::string &contentType) const {
    long status = tryPutObject(bucket, key, data, contentType);
    if (status == 404) {
        // Fresh storage: the bucket is created by the first upload.
        createBucket(bucket);
        status = tryPutObject(bucket, key, data, contentType);
    }
    if (status < 200 || status >= 300) {
        throw std::runtime_error("storage refused the upload: HTTP " + std::to_string(status));
    }
}

void MinioClient::createBucket(const std::string &bucket) const {
    const Curl curl = request(_endpoint + "/" + bucket, _credentials);
    curl_easy_setopt(curl.get(), CURLOPT_CUSTOMREQUEST, "PUT");
    curl_easy_setopt(curl.get(), CURLOPT_WRITEFUNCTION, discard);
    // 409 means a concurrent upload created it first.
    if (const long status = perform(curl); status != 200 && status != 409) {
        throw std::runtime_error("storage refused the bucket: HTTP " + std::to_string(status));
    }
}

long MinioClient::tryPutObject(const std::string &bucket, const std::string &key,
                               std::string_view data, const std::string &contentType) const {
    const Curl curl = request(_endpoint + "/" + bucket + "/" + key, _credentials);
    const std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headers(
        curl_slist_append(nullptr, ("Content-Type: " + contentType).c_str()), curl_slist_free_all);

    curl_easy_setopt(curl.get(), CURLOPT_UPLOAD, 1L);
    curl_easy_setopt(curl.get(), CURLOPT_HTTPHEADER, headers.get());
    curl_easy_setopt(curl.get(), CURLOPT_INFILESIZE_LARGE, static_cast<curl_off_t>(data.size()));
    curl_easy_setopt(curl.get(), CURLOPT_READFUNCTION, readUpload);
    curl_easy_setopt(curl.get(), CURLOPT_READDATA, &data);
    curl_easy_setopt(curl.get(), CURLOPT_WRITEFUNCTION, discard);

    return perform(curl);
}

std::optional<std::string> MinioClient::getObject(const std::string &bucket,
                                                  const std::string &key) const {
    const Curl curl = request(_endpoint + "/" + bucket + "/" + key, _credentials);
    std::string body;
    curl_easy_setopt(curl.get(), CURLOPT_WRITEFUNCTION, writeDownload);
    curl_easy_setopt(curl.get(), CURLOPT_WRITEDATA, &body);

    const long status = perform(curl);
    if (status == 404) return std::nullopt;
    if (status != 200) {
        throw std::runtime_error("storage refused the download: HTTP " + std::to_string(status));
    }
    return body;
}
