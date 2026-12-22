#pragma once

#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

struct Rendition {
    std::string suffix;  // "", "_md" or "_sm"
    int width;
    int height;
    std::string webp;
};

/// The upload is not an image we accept.
struct InvalidImage : std::runtime_error {
    using std::runtime_error::runtime_error;
};

/// The upload would take too much memory to decode.
struct ImageTooLarge : std::runtime_error {
    using std::runtime_error::runtime_error;
};

bool hasAllowedImageSignature(std::string_view content);

/// Decodes an upload and renders it in every size we serve, largest first. The
/// output is upright and carries no metadata: phone photos record where they were
/// taken, which for a listing is usually the seller's home.
std::vector<Rendition> renderAll(std::string_view upload);
