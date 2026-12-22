#pragma once

#include <cstddef>
#include <cstdlib>

/// Reads an integer environment variable, falling back when it is absent,
/// malformed or out of range.
inline long envLong(const char *name, long fallback, long min, long max) {
    const char *raw = std::getenv(name);
    if (raw == nullptr || raw[0] == '\0') return fallback;
    char *end = nullptr;
    const long value = std::strtol(raw, &end, 10);
    return *end == '\0' && value >= min && value <= max ? value : fallback;
}

inline size_t maxUploadBytes() {
    return static_cast<size_t>(envLong("MAX_UPLOAD_SIZE_MB", 10, 1, 50)) * 1024 * 1024;
}
