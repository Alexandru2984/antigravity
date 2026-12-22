# ── Build stage ──────────────────────────────────────────────
FROM ubuntu:24.04 AS builder

RUN apt-get update && apt-get install -y \
    cmake ninja-build git g++ pkg-config \
    libssl-dev libjsoncpp-dev uuid-dev zlib1g-dev \
    libc-ares-dev libvips-dev libcurl4-openssl-dev \
    && rm -rf /var/lib/apt/lists/*

# Build Drogon from source (pinned version)
WORKDIR /deps
RUN git clone --depth 1 --branch v1.9.6 https://github.com/drogonframework/drogon.git && \
    cd drogon && git submodule update --init && \
    mkdir build && cd build && \
    cmake -DCMAKE_BUILD_TYPE=Release -DBUILD_EXAMPLES=OFF -DBUILD_CTL=OFF .. && \
    make -j4 && make install

WORKDIR /app
COPY CMakeLists.txt .
COPY src/ ./src/
COPY tests/ ./tests/

RUN cmake -DCMAKE_BUILD_TYPE=Release -S . -B build && \
    cmake --build build -j4 && \
    ctest --test-dir build --output-on-failure

# ── Runtime stage ─────────────────────────────────────────────
FROM ubuntu:24.04 AS runtime

RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends \
    libvips libcurl4 libjsoncpp25 libssl3 libc-ares2 wget ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -r -s /bin/false app

WORKDIR /app
COPY --from=builder /app/build/image-service .

USER app
EXPOSE 4004

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD wget -qO- "http://localhost:${HTTP_PORT:-4004}/health" || exit 1

CMD ["./image-service"]
