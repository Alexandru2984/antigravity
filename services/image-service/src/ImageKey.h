#pragma once

#include <string>
#include <string_view>

/// Objects are named `<uuid>.webp`, `<uuid>_md.webp` and `<uuid>_sm.webp`.
/// Anything else is refused before it can become part of a storage URL, which is
/// requested with credentials that can read every bucket.
inline bool isValidImageKey(std::string_view key) {
    constexpr std::string_view extension = ".webp";
    if (!key.ends_with(extension)) return false;
    key.remove_suffix(extension.size());
    if (key.ends_with("_md") || key.ends_with("_sm")) key.remove_suffix(3);
    if (key.size() != 36) return false;

    for (size_t i = 0; i < key.size(); ++i) {
        const char c = key[i];
        const bool dash = i == 8 || i == 13 || i == 18 || i == 23;
        const bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
        if (dash ? c != '-' : !hex) return false;
    }
    return true;
}
