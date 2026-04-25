#include "audio_engine.h"
#include <cstring>
#include <cstdio>
#include <cmath>
#include <algorithm>

namespace songger {

AudioEngine::AudioEngine() = default;
AudioEngine::~AudioEngine() { shutdown(); }

bool AudioEngine::init(const AudioEngineConfig& config) {
  config_ = config;

  PaError err = Pa_Initialize();
  if (err != paNoError) {
    printf("[AudioEngine] Pa_Initialize failed: %s\n", Pa_GetErrorText(err));
    return false;
  }

  micRing_ = std::make_unique<RingBuffer>(2048, 1);
  correctedRing_ = std::make_unique<RingBuffer>(2048, 1);
  accompanimentRing_ = std::make_unique<RingBuffer>(8192, 2);
  aiCoverRing_ = std::make_unique<RingBuffer>(8192, 1);

  // Initialize pitch corrector
  pitchCorrector_ = std::make_unique<PitchCorrector>(config.sampleRate, config.bufferSize);
  pitchCorrector_->init();

  initialized_ = true;
  printf("[AudioEngine] init(sampleRate=%d, bufferSize=%d) OK\n",
         config.sampleRate, config.bufferSize);
  return true;
}

void AudioEngine::shutdown() {
  stopStream();

  if (pitchThread_.joinable()) {
    pitchThreadRunning_ = false;
    pitchThread_.join();
  }

  pitchCorrector_.reset();

  if (initialized_) {
    Pa_Terminate();
    initialized_ = false;
  }
  printf("[AudioEngine] shutdown()\n");
}

std::vector<DeviceInfo> AudioEngine::enumerateDevices() {
  std::vector<DeviceInfo> devices;

  if (!initialized_) {
    PaError err = Pa_Initialize();
    if (err != paNoError) return devices;
  }

  int numDevices = Pa_GetDeviceCount();
  for (int i = 0; i < numDevices; i++) {
    const PaDeviceInfo* paDev = Pa_GetDeviceInfo(i);
    if (!paDev) continue;

    DeviceInfo dev{};
    dev.id = i;
    strncpy(dev.name, paDev->name, sizeof(dev.name) - 1);
    dev.maxInputChannels = paDev->maxInputChannels;
    dev.maxOutputChannels = paDev->maxOutputChannels;
    dev.defaultSampleRate = paDev->defaultSampleRate;
    dev.isDefaultInput = (i == Pa_GetDefaultInputDevice());
    dev.isDefaultOutput = (i == Pa_GetDefaultOutputDevice());

    devices.push_back(dev);
  }

  if (!initialized_) {
    Pa_Terminate();
  }

  printf("[AudioEngine] enumerateDevices() found %zu devices\n", devices.size());
  return devices;
}

bool AudioEngine::setInputDevice(int deviceId) {
  config_.inputDeviceId = deviceId;
  printf("[AudioEngine] setInputDevice(%d)\n", deviceId);
  return true;
}

bool AudioEngine::setOutputDevice(int deviceId) {
  config_.outputDeviceId = deviceId;
  printf("[AudioEngine] setOutputDevice(%d)\n", deviceId);
  return true;
}

void AudioEngine::setPitchCorrection(float intensity, int scaleType) {
  if (pitchCorrector_) {
    pitchCorrector_->setIntensity(intensity);
    pitchCorrector_->setScaleType(static_cast<ScaleType>(scaleType));
  }
  printf("[AudioEngine] setPitchCorrection(intensity=%.2f, scaleType=%d)\n",
         intensity, scaleType);
}

void AudioEngine::setTranspose(int semitones) {
  if (pitchCorrector_) {
    pitchCorrector_->setTranspose(semitones);
  }
  printf("[AudioEngine] setTranspose(%d)\n", semitones);
}

void AudioEngine::setTrackVolume(int trackId, float volume) {
  if (trackId >= 0 && trackId < 3) {
    trackVolumes_[trackId] = volume;
    printf("[AudioEngine] setTrackVolume(track=%d, volume=%.2f)\n", trackId, volume);
  }
}

void AudioEngine::setDelayCompensation(int trackId, int ms) {
  if (trackId >= 0 && trackId < 3) {
    delayCompensationMs_[trackId] = ms;
    printf("[AudioEngine] setDelayCompensation(track=%d, ms=%d)\n", trackId, ms);
  }
}

void AudioEngine::loadAccompaniment(const char* wavPath) {
  printf("[AudioEngine] loadAccompaniment(%s)\n", wavPath ? wavPath : "(null)");
}

long long AudioEngine::getPlaybackPositionMs() const {
  if (!paOutputStream_) return 0;
  return static_cast<long long>(Pa_GetStreamTime(paOutputStream_) * 1000.0);
}

// ============================================================
// Pitch Correction Worker Thread
// Reads from micRing, processes through PitchCorrector, writes to correctedRing
// ============================================================

void AudioEngine::pitchCorrectionLoop() {
  printf("[AudioEngine] Pitch correction thread started\n");

  std::vector<float> inBuf(config_.bufferSize);
  std::vector<float> outBuf(config_.bufferSize);

  while (pitchThreadRunning_.load()) {
    size_t read = micRing_->read(inBuf.data(), config_.bufferSize);
    if (read > 0) {
      pitchCorrector_->process(inBuf.data(), outBuf.data(), read);
      correctedRing_->write(outBuf.data(), read);
    }
    // Small yield to prevent busy-waiting
    // In production, use a condition variable or semaphore for better efficiency
    std::this_thread::sleep_for(std::chrono::microseconds(500));
  }

  printf("[AudioEngine] Pitch correction thread stopped\n");
}

// ============================================================
// Stream Control
// ============================================================

bool AudioEngine::startStream() {
  if (!initialized_ || running_) return false;

  PaStreamParameters inputParams{};
  PaStreamParameters outputParams{};

  if (config_.inputDeviceId >= 0) {
    inputParams.device = config_.inputDeviceId;
    inputParams.channelCount = 1;
    inputParams.sampleFormat = paFloat32;
    inputParams.suggestedLatency = Pa_GetDeviceInfo(config_.inputDeviceId)->defaultLowInputLatency;
    inputParams.hostApiSpecificStreamInfo = nullptr;
  }

  if (config_.outputDeviceId >= 0) {
    outputParams.device = config_.outputDeviceId;
    outputParams.channelCount = 2;
    outputParams.sampleFormat = paFloat32;
    outputParams.suggestedLatency = Pa_GetDeviceInfo(config_.outputDeviceId)->defaultLowOutputLatency;
    outputParams.hostApiSpecificStreamInfo = nullptr;
  }

  PaError err = Pa_OpenStream(
    &paOutputStream_,
    config_.inputDeviceId >= 0 ? &inputParams : nullptr,
    config_.outputDeviceId >= 0 ? &outputParams : nullptr,
    config_.sampleRate,
    config_.bufferSize,
    paClipOff,
    paOutputCallback,
    this
  );

  if (err != paNoError) {
    printf("[AudioEngine] Pa_OpenStream failed: %s\n", Pa_GetErrorText(err));
    return false;
  }

  err = Pa_StartStream(paOutputStream_);
  if (err != paNoError) {
    printf("[AudioEngine] Pa_StartStream failed: %s\n", Pa_GetErrorText(err));
    Pa_CloseStream(paOutputStream_);
    paOutputStream_ = nullptr;
    return false;
  }

  // Start pitch correction thread
  pitchThreadRunning_ = true;
  pitchThread_ = std::thread(&AudioEngine::pitchCorrectionLoop, this);

  running_ = true;
  printf("[AudioEngine] Stream started (sampleRate=%d, bufferSize=%d)\n",
         config_.sampleRate, config_.bufferSize);
  return true;
}

void AudioEngine::stopStream() {
  if (!running_ || !paOutputStream_) return;

  Pa_StopStream(paOutputStream_);
  Pa_CloseStream(paOutputStream_);
  paOutputStream_ = nullptr;

  // Stop pitch correction thread
  pitchThreadRunning_ = false;
  if (pitchThread_.joinable()) {
    pitchThread_.join();
  }

  running_ = false;
  printf("[AudioEngine] Stream stopped\n");
}

// ============================================================
// PortAudio Callback (Real-time audio thread)
// CRITICAL: No blocking operations, no memory allocation, no I/O
// ============================================================

int AudioEngine::paOutputCallback(const void* inputBuffer, void* outputBuffer,
                                   unsigned long framesPerBuffer,
                                   const PaStreamCallbackTimeInfo* timeInfo,
                                   PaStreamCallbackFlags statusFlags,
                                   void* userData) {
  (void)timeInfo;
  auto* engine = static_cast<AudioEngine*>(userData);
  const float* in = static_cast<const float*>(inputBuffer);
  float* out = static_cast<float*>(outputBuffer);

  // XRUN handling
  if (statusFlags & paInputUnderflow) {
    if (engine->micRing_) engine->micRing_->clear();
  }
  if (statusFlags & paOutputUnderflow) {
    if (out) std::fill(out, out + framesPerBuffer * 2, 0.0f);
    return paContinue;
  }

  // 1. Write microphone input to micRing (for pitch correction thread)
  if (in && engine->micRing_) {
    engine->micRing_->write(in, framesPerBuffer);
  }

  // 2. Mix output: corrected vocal + accompaniment + AI cover
  if (out) {
    float* mix = out;
    std::fill(mix, mix + framesPerBuffer * 2, 0.0f);

    // Track 0: Corrected vocal (mono -> stereo)
    float vocalBuf[256] = {};
    size_t vocalRead = engine->correctedRing_->read(vocalBuf, framesPerBuffer);
    float vocalVol = engine->trackVolumes_[0];
    for (unsigned long i = 0; i < framesPerBuffer; i++) {
      float s = (i < vocalRead) ? vocalBuf[i] * vocalVol : 0.0f;
      mix[i * 2]     += s;
      mix[i * 2 + 1] += s;
    }

    // Track 1: Accompaniment (stereo)
    float accBuf[512] = {};
    size_t accRead = engine->accompanimentRing_->read(accBuf, framesPerBuffer);
    float accVol = engine->trackVolumes_[1];
    for (unsigned long i = 0; i < framesPerBuffer; i++) {
      if (i < accRead) {
        mix[i * 2]     += accBuf[i * 2] * accVol;
        mix[i * 2 + 1] += accBuf[i * 2 + 1] * accVol;
      }
    }

    // Track 2: AI Cover (mono -> stereo)
    float coverBuf[256] = {};
    size_t coverRead = engine->aiCoverRing_->read(coverBuf, framesPerBuffer);
    float coverVol = engine->trackVolumes_[2];
    for (unsigned long i = 0; i < framesPerBuffer; i++) {
      float s = (i < coverRead) ? coverBuf[i] * coverVol : 0.0f;
      mix[i * 2]     += s;
      mix[i * 2 + 1] += s;
    }

    // Soft limiter: tanh-based soft clipping, peak <= -1dBFS (~0.89)
    for (unsigned long i = 0; i < framesPerBuffer * 2; i++) {
      float s = mix[i];
      s = std::tanh(s * 1.5f) / 1.5f;
      s = std::clamp(s, -0.89f, 0.89f);
      mix[i] = s;
    }
  }

  return paContinue;
}

} // namespace songger
