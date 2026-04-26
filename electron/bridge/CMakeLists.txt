cmake_minimum_required(VERSION 3.25)
project(bridge VERSION 0.1.0 LANGUAGES CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(WIN32)
  set(CMAKE_WINDOWS_EXPORT_ALL_SYMBOLS ON)
  add_definitions(-DBRIDGE_EXPORTS)
  if(MSVC)
    add_compile_options(/utf-8)
  endif()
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
# aubio
# ============================================================
set(CMAKE_WINDOWS_EXPORT_ALL_SYMBOLS ON)
add_subdirectory(deps/aubio)

# ============================================================
# bridge.dll
# ============================================================
set(BRIDGE_SOURCES
  bridge.cpp
  ring_buffer.cpp
  audio_engine.cpp
  pitch_corrector.cpp
  ipc_stream.cpp
  deps/rubberband/single/RubberBandSingle.cpp
)

add_library(bridge SHARED ${BRIDGE_SOURCES})

target_include_directories(bridge PRIVATE
  deps/portaudio/include
  deps/aubio/src
  deps/rubberband
)

target_link_libraries(bridge PRIVATE
  portaudio
  aubio
)

if(WIN32)
  target_link_libraries(bridge PRIVATE
    ole32
    uuid
    winmm
    ws2_32
  )
endif()

set_target_properties(bridge PROPERTIES
  PREFIX ""  # Do not prefix with 'lib' on MinGW
  RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin
  ARCHIVE_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib
  LIBRARY_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib
)
