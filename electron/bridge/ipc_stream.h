#pragma once
#include <cstddef>
#include <cstdint>
#include <atomic>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <winsock2.h>
#endif

namespace songger {

/**
 * TcpAudioStream — lightweight blocking TCP client for real-time audio streaming.
 * Used to send/receive float32 PCM between bridge.dll and Python AI services.
 */
class TcpAudioStream {
public:
  TcpAudioStream();
  ~TcpAudioStream();

  // Connect as client to host:port
  bool connect(const char* host, int port);
  // Disconnect and cleanup
  void disconnect();
  // Send raw bytes (blocking)
  bool send(const uint8_t* data, size_t len);
  // Receive exact len bytes (blocking)
  bool receive(uint8_t* data, size_t len);
  // Receive up to maxLen bytes, returns actual bytes read
  int receivePartial(uint8_t* data, size_t maxLen);

  bool isConnected() const { return connected_.load(); }

private:
#ifdef _WIN32
  SOCKET socket_ = INVALID_SOCKET;
#else
  int socket_ = -1;
#endif
  std::atomic<bool> connected_{false};
  bool winsockInit_ = false;
};

/**
 * AiCoverPipeline — manages two TCP connections to the RVC streaming service.
 *   inputStream_  → sends corrected vocal to AI (port 9999)
 *   outputStream_ → receives AI cover back (port 9998)
 */
class AiCoverPipeline {
public:
  AiCoverPipeline(int sampleRate, int channels, int blockFrames);
  ~AiCoverPipeline();

  // Start connections to Python service
  bool start();
  void stop();

  // Send a block of float32 audio to AI input
  void sendInput(const float* data, size_t frames);
  // Receive a block of float32 audio from AI output (returns frames read)
  size_t receiveOutput(float* data, size_t frames);

  bool isRunning() const { return running_.load(); }

private:
  int sampleRate_;
  int channels_;
  int blockFrames_;

  TcpAudioStream inputStream_;
  TcpAudioStream outputStream_;

  std::atomic<bool> running_{false};
  std::thread outputReaderThread_;
  std::thread inputWriterThread_;

  // Ring buffer for received AI audio (thread-safe, single-producer single-consumer)
  std::vector<float> recvBuffer_;
  std::atomic<size_t> recvWriteIdx_{0};
  std::atomic<size_t> recvReadIdx_{0};
  size_t recvCapacity_ = 0;
  size_t recvMask_ = 0;

  void outputReaderLoop();
  void inputWriterLoop();

  // Shared state for writer
  std::vector<float> sendBuffer_;
  std::atomic<size_t> sendWriteIdx_{0};
  std::atomic<size_t> sendReadIdx_{0};
  size_t sendCapacity_ = 0;
  size_t sendMask_ = 0;
};

} // namespace songger
