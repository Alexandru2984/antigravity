cmake_minimum_required(VERSION 3.16)
project(image-service)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(Drogon REQUIRED)
find_package(CURL REQUIRED)
find_package(PkgConfig REQUIRED)

pkg_check_modules(VIPS REQUIRED IMPORTED_TARGET vips-cpp)
pkg_check_modules(UUID REQUIRED IMPORTED_TARGET uuid)

add_library(image-core STATIC src/ImageProcessor.cpp)
target_include_directories(image-core PUBLIC src/)
target_link_libraries(image-core PUBLIC PkgConfig::VIPS)
target_compile_options(image-core PRIVATE -Wall -Wextra)

add_executable(image-service
    src/main.cpp
    src/ImageController.cpp
    src/MinioClient.cpp
)
target_link_libraries(image-service PRIVATE
    image-core
    Drogon::Drogon
    CURL::libcurl
    PkgConfig::UUID
)
target_compile_options(image-service PRIVATE -Wall -Wextra)

enable_testing()
add_executable(image-tests tests/image_tests.cpp)
target_link_libraries(image-tests PRIVATE image-core)
add_test(NAME image-tests COMMAND image-tests)
