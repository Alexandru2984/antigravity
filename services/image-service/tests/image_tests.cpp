#include <cstdlib>
#include <iostream>
#include <string>
#include <vips/vips8>

#include "ImageKey.h"
#include "ImageProcessor.h"

namespace {
int failures = 0;

void check(bool condition, const std::string &what) {
    if (condition) return;
    std::cerr << "FAIL: " << what << "\n";
    ++failures;
}

template <typename Error>
bool rejects(std::string_view upload) {
    try {
        renderAll(upload);
    } catch (const Error &) {
        return true;
    }
    return false;
}

std::string encode(vips::VImage image, const char *format) {
    void *buffer = nullptr;
    size_t length = 0;
    image.write_to_buffer(format, &buffer, &length);
    std::string bytes(static_cast<const char *>(buffer), length);
    g_free(buffer);
    return bytes;
}

vips::VImage canvas(int width, int height) {
    return vips::VImage::black(width, height, vips::VImage::option()->set("bands", 3))
        .copy(vips::VImage::option()->set("interpretation", VIPS_INTERPRETATION_sRGB));
}

void keysAreStrict() {
    const std::string id = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
    for (const auto &key : {id + ".webp", id + "_md.webp", id + "_sm.webp"}) {
        check(isValidImageKey(key), "accepts " + key);
    }
    for (const auto &key : {
             std::string(), id, id + ".png", id + "_xl.webp", id + "_md_sm.webp",
             "../" + id + ".webp", id + ".webp?x=.webp", id + std::string(".webp\0.webp", 11),
             std::string("6F9619FF-8B86-4D01-B42D-00CF4FC964FF.webp"),
             std::string("../../other-bucket/secret-document-123456.webp"),
             std::string("..%2f..%2fother-bucket%2fsecret-docum.webp"),
         }) {
        check(!isValidImageKey(key), "refuses " + key);
    }
}

void metadataIsRemovedAndOrientationApplied() {
    auto photo = canvas(2000, 1000).copy();
    photo.set("exif-ifd0-Orientation", "6 (Right-top, Short, 1 components, 2 bytes)");
    photo.set("orientation", 6);
    photo.set("exif-ifd3-GPSLatitude", "46/1 46/1 13/1 (46, 46, 13, Rational, 3 components, 24 bytes)");
    const auto upload = encode(photo, ".jpg");
    check(upload.find("Exif") != std::string::npos, "the fixture carries EXIF");

    const auto renditions = renderAll(upload);
    check(renditions.size() == 3, "three renditions");
    const int edges[] = {1600, 800, 320};
    for (size_t i = 0; i < renditions.size(); ++i) {
        const auto &r = renditions[i];
        check(r.height == edges[i] && r.width == edges[i] / 2, "upright and scaled" + r.suffix);
        check(r.webp.find("EXIF") == std::string::npos, "no EXIF" + r.suffix);
        check(r.webp.find("ICCP") == std::string::npos, "no profile" + r.suffix);
    }
}

void smallImagesAreNotEnlarged() {
    for (const char *format : {".jpg", ".png", ".webp", ".avif"}) {
        const auto renditions = renderAll(encode(canvas(100, 60), format));
        for (const auto &r : renditions) {
            check(r.width == 100 && r.height == 60, std::string("keeps size of ") + format);
        }
    }
}

void hostileUploadsAreRefused() {
    check(rejects<InvalidImage>(""), "empty");
    check(rejects<InvalidImage>("<svg xmlns='http://www.w3.org/2000/svg'/>"), "svg");
    check(rejects<InvalidImage>("GIF89a-------------"), "gif");
    check(rejects<InvalidImage>("\xff\xd8\xff garbage that is not a jpeg"), "fake jpeg");
    const auto png = encode(canvas(400, 400), ".png");
    check(rejects<InvalidImage>(std::string_view(png).substr(0, png.size() / 2)), "truncated png");
    check(rejects<ImageTooLarge>(encode(canvas(8000, 5001), ".png")), "decompression bomb");
}
}

int main(int, char **argv) {
    if (VIPS_INIT(argv[0])) return 1;
    vips_block_untrusted_set(TRUE);
    keysAreStrict();
    metadataIsRemovedAndOrientationApplied();
    smallImagesAreNotEnlarged();
    hostileUploadsAreRefused();
    if (failures == 0) std::cout << "all image tests passed\n";
    return failures == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
