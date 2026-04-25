#pragma once

#include "bridge.h"
#include "ring_buffer.h"
#include "pitch_corrector.h"
#include <portaudio.h>
#include <memory>
#include <vector>
#include <atomic>
#include <thread>
#include <mutex>
#include <condition_variable>

namespace songger {

enum class TrackId {
  VOCAL_CORRECTED = 0,
  ACCOMPANIMENT = 1,
  AI_COVER = 2
};

struct AudioEngineConfig {
  int sampleRate = 44100;
  int bufferSize = 128;
  int inputDeviceId = -1;
  int outputDeviceId = -1;
};

class AudioEngine {
public:
  AudioEngine();
  ~AudioEngine();

  bool init(const AudioEngineConfig& config);
  void shutdown();

  // Stream control
  bool startStream();
  void stopStream();

  // Device management
  std::vector<DeviceInfo> enumerateDevices();
  bool setInputDevice(int deviceId);
  bool setOutputDevice(int deviceId);

  // Pitch correction
  void setPitchCorrection(float intensity, int scaleType);
  void setTranspose(int semitones);

  // Mixer control
  void setTrackVolume(int trackId, float volume);
  void setDelayCompensation(int trackId, int ms);
  void loadAccompaniment(const char* wavPath);

  // Clock (hardware-accurate, driven by PortAudio)
  long long getPlaybackPositionMs() const;

  // State
  bool isRunning() const { return running_.load(); }

  // Ring Buffer access (for external modules like RVC)
  RingBuffer* getMicRingBuffer() { return micRing_.get(); }
  RingBuffer* getCorrectedRingBuffer() { return correctedRing_.get(); }
  RingBuffer* getAICoverRingBuffer() { return aiCoverRing_.get(); }

private:
  AudioEngineConfig config_;
  bool initialized_ = false;
  std::atomic<bool> running_{false};

  float trackVolumes_[3] = {1.0f, 1.0f, 1.0f};
  int delayCompensationMs_[3] = {0, 0, 0};

  std::unique_ptr<RingBuffer> micRing_;
  std::unique_ptr<RingBuffer> correctedRing_;
  std::unique_ptr<RingBuffer> accompanimentRing_;
  std::unique_ptr<RingBuffer> aiCoverRing_;

  std::unique_ptr<PitchCorrector> pitchCorrector_;

  // Pitch correction worker thread
  std::thread pitchThread_;
  std::atomic<bool> pitchThreadRunning_{false};
  void pitchCorrectionLoop();

  PaStream* paOutputStream_ = nullptr;

  static int paOutputCallback(const void* inputBuffer, void* outputBuffer,
                              unsigned long framesPerBuffer,
                              const PaStreamCallbackTimeInfo* timeInfo,
                              PaStreamCallbackFlags statusFlags,
                              void* userData);
};

} // namespace songger
