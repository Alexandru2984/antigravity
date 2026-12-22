#include <curl/curl.h>
#include <drogon/drogon.h>
#include <vips/vips8>

#include "Config.h"

namespace {
constexpr const char *kUploadTempPath = "/tmp/drogon-uploads";
constexpr size_t kMultipartOverhead = 64 * 1024;
}

int main(int argc, char **argv) {
    // libvips must be initialized before any VImage operation, otherwise its
    // GObject types are unregistered and image processing aborts the worker
    // ("cannot retrieve class for invalid (unclassed) type").
    if (VIPS_INIT(argc > 0 ? argv[0] : "image-service")) {
        LOG_ERROR << "Failed to initialize libvips";
        return 1;
    }
    // Uploads are hostile: keep to the decoders libvips considers robust.
    vips_block_untrusted_set(TRUE);
    vips_concurrency_set(2);
    vips_cache_set_max(0);
    curl_global_init(CURL_GLOBAL_DEFAULT);

    const auto port = static_cast<uint16_t>(envLong("HTTP_PORT", 4004, 1, 65535));
    const auto maxBody = maxUploadBytes() + kMultipartOverhead;
    LOG_INFO << "Starting image-service on port " << port;
    drogon::app()
        .setClientMaxBodySize(maxBody)
        .setClientMaxMemoryBodySize(maxBody)
        .setUploadPath(kUploadTempPath)
        // Handlers block on storage; one slow upload must not stall downloads.
        .setThreadNum(4)
        .addListener("0.0.0.0", port)
        .run();
    vips_shutdown();
    curl_global_cleanup();
    return 0;
}
