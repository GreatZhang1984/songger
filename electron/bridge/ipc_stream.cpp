#include "ipc_stream.h"
#include <cstring>
#include <cstdio>

#ifdef _WIN32
#include <ws2tcpip.h>
#pragma comment(lib, "ws2_32.lib")
#endif

namespace songger {

// ============================================================
// TcpAudioStream
// ============================================================

TcpAudioStream::TcpAudioStream() {
#ifdef _WIN32
  WSADATA wsaData;
  int rc = WSAStartup(MAKEWORD(2, 2), &wsaData);
  if (rc == 0) {
    winsockInit_ = true;
  }
#endif
}

TcpAudioStream::~TcpAudioStream() {
  disconnect();
#ifdef _WIN32
  if (winsockInit_) {
    WSACleanup();
  }
#endif
}

bool TcpAudioStream::connect(const char* host, int port) {
  disconnect();

#ifdef _WIN32
  socket_ = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (socket_ == INVALID_SOCKET) {
    printf("[TcpAudioStream] socket() failed: %d\n", WSAGetLastError());
    return false;
  }

  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(static_cast<u_short>(port));
  inet_pton(AF_INET, host, &addr.sin_addr);

  int rc = ::connect(socket_, reinterpret_cast<sockaddr*>(&addr), sizeof(addr));
  if (rc == SOCKET_ERROR) {
    printf("[TcpAudioStream] connect(%s:%d) failed: %d\n", host, port, WSAGetLastError());
    closesocket(socket_);
    socket_ = INVALID_SOCKET;
    return false;
  }
#else
  socket_ = ::socket(AF_INET, SOCK_STREAM, 0);
  if (socket_ < 0) return false;

  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(static_cast<uint16_t>(port));
  inet_pton(AF_INET, host, &addr.sin_addr);

  int rc = ::connect(socket_, reinterpret_cast<sockaddr*>(&addr), sizeof(addr));
  if (rc < 0) {
    ::close(socket_);
    socket_ = -1;
    return false;
  }
#endif

  connected_.store(true);
  printf("[TcpAudioStream] Connected to %s:%d\n", host, port);
  return true;
}

void TcpAudioStream::disconnect() {
  if (!connected_.load()) return;
  connected_.store(false);

#ifdef _WIN32
  if (socket_ != INVALID_SOCKET) {
    shutdown(socket_, SD_BOTH);
    closesocket(socket_);
    socket_ = INVALID_SOCKET;
  }
#else
  if (socket_ >= 0) {
    shutdown(socket_, SHUT_RDWR);
    ::close(socket_);
    socket_ = -1;
  }
#endif
}

bool TcpAudioStream::send(const uint8_t* data, size_t len) {
  if (!connected_.load()) return false;

  size_t sent = 0;
  while (sent < len) {
#ifdef _WIN32
    int rc = ::send(socket_, reinterpret_cast<const char*>(data + sent), static_cast<int>(len - sent), 0);
    if (rc == SOCKET_ERROR) {
      printf("[TcpAudioStream] send() failed: %d\n", WSAGetLastError());
      connected_.store(false);
      return false;
    }
#else
    ssize_t rc = ::send(socket_, data + sent, len - sent, 0);
    if (rc < 0) {
      connected_.store(false);
      return false;
    }
#endif
    sent += static_cast<size_t>(rc);
  }
  return true;
}

bool TcpAudioStream::receive(uint8_t* data, size_t len) {
  if (!connected_.load()) return false;

  size_t received = 0;
  while (received < len) {
#ifdef _WIN32
    int rc = ::recv(socket_, reinterpret_cast<char*>(data + received), static_cast<int>(len - received), 0);
    if (rc <= 0) {
      if (rc < 0) {
        printf("[TcpAudioStream] recv() failed: %d\n", WSAGetLastError());
      } else {
        printf("[TcpAudioStream] Connection closed by peer\n");
      }
      connected_.store(false);
      return false;
    }
#else
    ssize_t rc = ::recv(socket_, data + received, len - received, 0);
    if (rc <= 0) {
      connected_.store(false);
      return false;
    }
#endif
    received += static_cast<size_t>(rc);
  }
  return true;
}

int TcpAudioStream::receivePartial(uint8_t* data, size_t maxLen) {
  if (!connected_.load()) return -1;

#ifdef _WIN32
  int rc = ::recv(socket_, reinterpret_cast<char*>(data), static_cast<int>(maxLen), 0);
  if (rc <= 0) {
    if (rc < 0) {
      printf("[TcpAudioStream] recv() failed: %d\n", WSAGetLastError());
    }
    connected_.store(false);
    return rc;
  }
  return rc;
#else
  ssize_t rc = ::recv(socket_, data, maxLen, 0);
  if (rc <= 0) {
    connected_.store(false);
    return static_cast<int>(rc);
  }
  return static_cast<int>(rc);
#endif
}

// ============================================================
// AiCoverPipeline
// ============================================================

AiCoverPipeline::AiCoverPipeline(int sampleRate, int channels, int blockFrames)
  : sampleRate_(sampleRate), channels_(channels), blockFrames_(blockFrames) {
  // Power-of-2 ring buffers
  size_t cap = 1;
  while (cap < blockFrames * 16) cap <<= 1;
  recvCapacity_ = cap;
  recvMask_ = cap - 1;
  recvBuffer_.resize(cap * channels);

  cap = 1;
  while (cap < blockFrames * 16) cap <<= 1;
  sendCapacity_ = cap;
  sendMask_ = cap - 1;
  sendBuffer_.resize(cap * channels);
}

AiCoverPipeline::~AiCoverPipeline() {
  stop();
}

bool AiCoverPipeline::start() {
  if (running_.load()) return true;

  printf("[AiCoverPipeline] Starting (sr=%d, ch=%d, frames=%d)\n",
         sampleRate_, channels_, blockFrames_);

  // Connect input stream (to RVC input port)
  if (!inputStream_.connect("127.0.0.1", 9999)) {
    printf("[AiCoverPipeline] Failed to connect input stream to 127.0.0.1:9999\n");
    printf("[AiCoverPipeline] Make sure rvc_streaming_service.py is running\n");
    return false;
  }

  // Send header: sampleRate, channels, blockFrames
  int32_t header[3] = { sampleRate_, channels_, blockFrames_ };
  if (!inputStream_.send(reinterpret_cast<uint8_t*>(header), sizeof(header))) {
    inputStream_.disconnect();
    return false;
  }

  // Connect output stream (from RVC output port)
  // Small delay to let Python set up its output server
  std::this_thread::sleep_for(std::chrono::milliseconds(200));
  if (!outputStream_.connect("127.0.0.1", 9998)) {
    printf("[AiCoverPipeline] Failed to connect output stream to 127.0.0.1:9998\n");
    inputStream_.disconnect();
    return false;
  }

  running_ = true;
  outputReaderThread_ = std::thread(&AiCoverPipeline::outputReaderLoop, this);
  inputWriterThread_ = std::thread(&AiCoverPipeline::inputWriterLoop, this);

  printf("[AiCoverPipeline] Started successfully\n");
  return true;
}

void AiCoverPipeline::stop() {
  if (!running_.load()) return;
  running_.store(false);

  inputStream_.disconnect();
  outputStream_.disconnect();

  if (outputReaderThread_.joinable()) outputReaderThread_.join();
  if (inputWriterThread_.joinable()) inputWriterThread_.join();

  printf("[AiCoverPipeline] Stopped\n");
}

void AiCoverPipeline::sendInput(const float* data, size_t frames) {
  const size_t writeIdx = sendWriteIdx_.load(std::memory_order_relaxed);
  const size_t readIdx = sendReadIdx_.load(std::memory_order_acquire);
  size_t available = sendCapacity_ - (writeIdx - readIdx);
  size_t toWrite = std::min(frames, available);

  if (toWrite == 0) return;

  size_t pos = writeIdx & sendMask_;
  size_t first = std::min(toWrite, sendCapacity_ - pos);
  std::memcpy(&sendBuffer_[pos * channels_], data, first * channels_ * sizeof(float));
  if (toWrite > first) {
    std::memcpy(&sendBuffer_[0], data + first * channels_, (toWrite - first) * channels_ * sizeof(float));
  }
  sendWriteIdx_.store(writeIdx + toWrite, std::memory_order_release);
}

size_t AiCoverPipeline::receiveOutput(float* data, size_t frames) {
  const size_t readIdx = recvReadIdx_.load(std::memory_order_relaxed);
  const size_t writeIdx = recvWriteIdx_.load(std::memory_order_acquire);
  size_t available = writeIdx - readIdx;
  size_t toRead = std::min(frames, available);

  if (toRead == 0) {
    std::fill(data, data + frames * channels_, 0.0f);
    return 0;
  }

  size_t pos = readIdx & recvMask_;
  size_t first = std::min(toRead, recvCapacity_ - pos);
  std::memcpy(data, &recvBuffer_[pos * channels_], first * channels_ * sizeof(float));
  if (toRead > first) {
    std::memcpy(data + first * channels_, &recvBuffer_[0], (toRead - first) * channels_ * sizeof(float));
  }

  if (toRead < frames) {
    std::fill(data + toRead * channels_, data + frames * channels_, 0.0f);
  }

  recvReadIdx_.store(readIdx + toRead, std::memory_order_release);
  return toRead;
}

void AiCoverPipeline::outputReaderLoop() {
  printf("[AiCoverPipeline] Output reader thread started\n");
  const size_t packetBytes = blockFrames_ * channels_ * sizeof(float);
  std::vector<float> packet(blockFrames_ * channels_);

  while (running_.load()) {
    if (!outputStream_.isConnected()) {
      std::this_thread::sleep_for(std::chrono::milliseconds(10));
      continue;
    }

    bool ok = outputStream_.receive(reinterpret_cast<uint8_t*>(packet.data()), packetBytes);
    if (!ok) break;

    // Write to recv ring buffer
    const size_t writeIdx = recvWriteIdx_.load(std::memory_order_relaxed);
    const size_t readIdx = recvReadIdx_.load(std::memory_order_acquire);
    size_t available = recvCapacity_ - (writeIdx - readIdx);
    size_t toWrite = std::min<size_t>(blockFrames_, available);

    if (toWrite > 0) {
      size_t pos = writeIdx & recvMask_;
      size_t first = std::min(toWrite, recvCapacity_ - pos);
      std::memcpy(&recvBuffer_[pos * channels_], packet.data(), first * channels_ * sizeof(float));
      if (toWrite > first) {
        std::memcpy(&recvBuffer_[0], packet.data() + first * channels_, (toWrite - first) * channels_ * sizeof(float));
      }
      recvWriteIdx_.store(writeIdx + toWrite, std::memory_order_release);
    }
  }

  printf("[AiCoverPipeline] Output reader thread stopped\n");
}

void AiCoverPipeline::inputWriterLoop() {
  printf("[AiCoverPipeline] Input writer thread started\n");
  const size_t packetBytes = blockFrames_ * channels_ * sizeof(float);
  std::vector<float> packet(blockFrames_ * channels_);

  while (running_.load()) {
    if (!inputStream_.isConnected()) {
      std::this_thread::sleep_for(std::chrono::milliseconds(10));
      continue;
    }

    const size_t readIdx = sendReadIdx_.load(std::memory_order_relaxed);
    const size_t writeIdx = sendWriteIdx_.load(std::memory_order_acquire);
    size_t available = writeIdx - readIdx;
    size_t toRead = std::min<size_t>(blockFrames_, available);

    if (toRead < blockFrames_) {
      // Not enough data: send zeros or wait
      std::this_thread::sleep_for(std::chrono::microseconds(500));
      continue;
    }

    size_t pos = readIdx & sendMask_;
    size_t first = std::min(toRead, sendCapacity_ - pos);
    std::memcpy(packet.data(), &sendBuffer_[pos * channels_], first * channels_ * sizeof(float));
    if (toRead > first) {
      std::memcpy(packet.data() + first * channels_, &sendBuffer_[0], (toRead - first) * channels_ * sizeof(float));
    }
    sendReadIdx_.store(readIdx + toRead, std::memory_order_release);

    bool ok = inputStream_.send(reinterpret_cast<uint8_t*>(packet.data()), packetBytes);
    if (!ok) break;
  }

  printf("[AiCoverPipeline] Input writer thread stopped\n");
}

} // namespace songger
