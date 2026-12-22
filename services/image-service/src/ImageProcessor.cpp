#include "ImageProcessor.h"

#include <cstdint>
#include <memory>
#include <vips/vips8>

namespace {
constexpr int64_t kMaxPixels = 40'000'000;
constexpr int kQuality = 80;

struct Size {
    const char *suffix;
    int edge;
};
constexpr Size kSizes[] = {{"", 1600}, {"_md", 800}, {"_sm", 320}};

Rendition render(std::string_view upload, const Size &size) {
    // Fits the image into a square box, applying the EXIF orientation. libvips
    // decodes at reduced resolution when it can, so this stays cheap.
    auto *blob = vips_blob_new(nullptr, upload.data(), upload.size());
    const std::unique_ptr<VipsBlob, void (*)(VipsBlob *)> guard(
        blob, [](VipsBlob *b) { vips_area_unref(VIPS_AREA(b)); });
    vips::VImage image = vips::VImage::thumbnail_buffer(
        blob, size.edge,
        vips::VImage::option()
            ->set("height", size.edge)
            ->set("size", VIPS_SIZE_DOWN)
            ->set("export_profile", "srgb")
            ->set("fail_on", VIPS_FAIL_ON_ERROR));

    void *buffer = nullptr;
    size_t length = 0;
    image.write_to_buffer(".webp", &buffer, &length,
                          vips::VImage::option()
                              ->set("Q", kQuality)
                              ->set("keep", VIPS_FOREIGN_KEEP_NONE));
    const std::unique_ptr<void, decltype(&g_free)> bufferGuard(buffer, g_free);
    return {size.suffix, image.width(), image.height(),
            std::string(static_cast<const char *>(buffer), length)};
}
}

bool hasAllowedImageSignature(std::string_view content) {
    using namespace std::string_view_literals;
    if (content.starts_with("\xff\xd8\xff"sv)) return true;
    if (content.starts_with("\x89PNG\r\n\x1a\n"sv)) return true;
    if (content.size() < 12) return false;
    if (content.starts_with("RIFF"sv) && content.substr(8, 4) == "WEBP"sv) return true;
    const auto brand = content.substr(8, 4);
    return content.substr(4, 4) == "ftyp"sv && (brand == "avif"sv || brand == "avis"sv);
}

std::vector<Rendition> renderAll(std::string_view upload) {
    if (!hasAllowedImageSignature(upload)) throw InvalidImage("unsupported image type");

    try {
        // Reads the header only; pixels are not decoded yet.
        const vips::VImage header =
            vips::VImage::new_from_buffer(upload.data(), upload.size(), "");
        const int64_t pixels =
            static_cast<int64_t>(header.width()) * static_cast<int64_t>(header.height());
        if (pixels > kMaxPixels) throw ImageTooLarge("image exceeds 40 megapixels");

        std::vector<Rendition> renditions;
        for (const auto &size : kSizes) renditions.push_back(render(upload, size));
        return renditions;
    } catch (const vips::VError &error) {
        vips_error_clear();
        throw InvalidImage(error.what());
    }
}
