#pragma once

#include <optional>
#include <string>
#include <string_view>

/// Minimal S3 client. Keys must already be validated: they become part of a URL.
class MinioClient {
public:
    MinioClient();
    /// Creates the bucket if needed; throws when the object could not be stored.
    void putObject(const std::string &bucket, const std::string &key, std::string_view data,
                   const std::string &contentType) const;
    /// Empty when the object does not exist; throws on any other failure.
    std::optional<std::string> getObject(const std::string &bucket, const std::string &key) const;

private:
    long tryPutObject(const std::string &bucket, const std::string &key, std::string_view data,
                      const std::string &contentType) const;
    void createBucket(const std::string &bucket) const;

    std::string _endpoint;
    std::string _credentials;
};
