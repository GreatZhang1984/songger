cmake_minimum_required(VERSION 3.25)
project(bridge VERSION 0.1.0 LANGUAGES CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(WIN32)
  set(CMAKE_WINDOWS_EXPORT_ALL_SYMBOLS ON)
  add_definitions(-DBRIDGE_EXPORTS)
  add_compile_options(/utf-8)
endif()

# ============================================================
# PortAudio (WASAPI)
# ============================================================
set(PA_BUILD_SHARED ON CACHE BOOL "" FORCE)
set(PA_BUILD_STATIC OFF CACHE BOOL "" FORCE)
set(PA_USE_WASAPI ON CACHE BOOL "" FORCE)
set(PA_USE_ASIO OFF CACHE BOOL "" FORCE)
set(PA_USE_DS OFF CACHE BOOL "" FORCE)
set(PA_USE_WMME OFF CACHE BOOL "" FORCE)
set(PA_USE_WDMKS OFF CACHE BOOL "" FORCE)

add_subdirectory(deps/portaudio)

# ============================================================
# aubio + Rubber Band (TODO: Phase 2 - compile locally)
# ============================================================
# After compiling aubio and Rubber Band on local machine:
# 1. Build aubio: cd deps/aubio && python waf configure build --prefix=../aubio-install
# 2. Build Rubber Band: cd deps/rubberband && meson setup build && ninja -C build
# 3. Update the paths below to point to the compiled libraries

# TODO: Uncomment after local compilation
# set(AUBIO_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/deps/aubio-install")
# set(RUBBERBAND_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/deps/rubberband/build")

# Source files
set(BRIDGE_SOURCES
  bridge.cpp
  ring_buffer.cpp
  audio_engine.cpp
  pitch_corrector.cpp
)

add_library(bridge SHARED ${BRIDGE_SOURCES})

target_include_directories(bridge PRIVATE
  deps/portaudio/include
  # TODO: Add after local compilation
  # deps/aubio/src
  # deps/aubio-install/include
  # deps/rubberband/src
  # deps/rubberband/build
)

target_link_libraries(bridge PRIVATE
  portaudio
  # TODO: Add after local compilation
  # ${AUBIO_ROOT}/lib/aubio.lib
  # ${RUBBERBAND_ROOT}/librubberband.dll.a
)

if(WIN32)
  target_link_libraries(bridge PRIVATE
    ole32
    uuid
    winmm
  )
endif()

set_target_properties(bridge PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin
  ARCHIVE_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib
  LIBRARY_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib
)
