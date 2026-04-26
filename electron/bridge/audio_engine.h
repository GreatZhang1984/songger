#pragma once

#include "bridge.h"
#include "ring_buffer.h"
#include "pitch_corrector.h"
#include "ipc_stream.h"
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
  bool wasapiExclusive = false;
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
  void setWasapiExclusive(bool exclusive) { config_.wasapiExclusive = exclusive; }

  // Pitch correction
  void setPitchCorrection(float intensity, int scaleType);
  void setTranspose(int semitones);

  // Mixer control
  void setTrackVolume(int trackId, float volume);
  void setDelayCompensation(int trackId, int ms);
  void loadAccompaniment(const char* wavPath);

  // RMS levels for UI VUMeter
  void getRmsLevels(float* out) const;

  // Clock (hardware-accurate, driven by PortAudio)
  long long getPlaybackPositionMs() const;

  // AI Cover pipeline control
  void setAiCoverEnabled(bool enable);
  bool isAiCoverEnabled() const { return aiCoverEnabled_.load(); }

  // Noise gate
  void setNoiseGateThreshold(float thresholdDb) { noiseGateThresholdDb_.store(thresholdDb, std::memory_order_relaxed); }

  // Performance stats
  struct Stats {
    int xrunCount = 0;          // Total xruns (underflow + overflow)
    double inputLatencyMs = 0;  // Measured input latency
    double outputLatencyMs = 0; // Measured output latency
    double totalLatencyMs = 0;  // Estimated round-trip latency
    int bufferSize = 0;
    int sampleRate = 0;
  };
  Stats getStats() const;

  // State
  bool isRunning() const { return running_.load(); }
  const AudioEngineConfig& getConfig() const { return config_; }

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

  // Noise gate state (applied to mic input before pitch correction)
  std::atomic<float> noiseGateThresholdDb_{-50.0f};  // Gate opens above this level
  std::atomic<bool> noiseGateOpen_{false};
  float noiseGateEnvelope_ = 0.0f;  // Smoothed envelope for gate

  std::unique_ptr<RingBuffer> micRing_;
  std::unique_ptr<RingBuffer> correctedRing_;
  std::unique_ptr<RingBuffer> aiCoverRing_;

  // Accompaniment: loaded into memory, played directly in callback
  std::vector<float> accompanimentData_; // interleaved stereo, resampled to config_.sampleRate
  std::atomic<size_t> accompanimentReadPos_{0};
  int accompanimentSampleRate_ = 0;

  std::unique_ptr<PitchCorrector> pitchCorrector_;

  // Pitch correction worker thread
  std::thread pitchThread_;
  std::atomic<bool> pitchThreadRunning_{false};
  void pitchCorrectionLoop();

  // RMS levels (atomic, updated in PortAudio callback)
  alignas(64) mutable std::atomic<float> rmsLevels_[3] = {-99.0f, -99.0f, -99.0f};

  // Performance counters (atomic, updated in callback)
  alignas(64) mutable std::atomic<int> xrunCount_{0};

  // AI Cover streaming pipeline
  std::atomic<bool> aiCoverEnabled_{false};
  std::unique_ptr<AiCoverPipeline> aiCoverPipeline_;

  PaStream* paOutputStream_ = nullptr;

  static int paOutputCallback(const void* inputBuffer, void* outputBuffer,
                              unsigned long framesPerBuffer,
                              const PaStreamCallbackTimeInfo* timeInfo,
                              PaStreamCallbackFlags statusFlags,
                              void* userData);
};

} // namespace songger
