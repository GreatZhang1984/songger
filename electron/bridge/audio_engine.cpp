#include "audio_engine.h"
#include <cstring>
#include <cstdio>
#include <cmath>
#include <algorithm>
#include <fstream>
#include <chrono>

#ifdef _WIN32
#include <pa_win_wasapi.h>
#endif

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

// ============================================================
// Simple WAV loader (PCM16 and IEEE float 32-bit)
// ============================================================
struct WavHeader {
  char riff[4];
  uint32_t fileSize;
  char wave[4];
};

struct FmtChunk {
  char id[4];
  uint32_t size;
  uint16_t format;
  uint16_t channels;
  uint32_t sampleRate;
  uint32_t byteRate;
  uint16_t blockAlign;
  uint16_t bitsPerSample;
};

struct DataChunk {
  char id[4];
  uint32_t size;
};

void AudioEngine::loadAccompaniment(const char* wavPath) {
  printf("[AudioEngine] loadAccompaniment entry\n");
  fflush(stdout);
  if (!wavPath) {
    printf("[AudioEngine] loadAccompaniment(null)\n");
    fflush(stdout);
    return;
  }

  std::ifstream file(wavPath, std::ios::binary);
  if (!file) {
    printf("[AudioEngine] Failed to open WAV: %s\n", wavPath);
    fflush(stdout);
    return;
  }

  WavHeader header;
  file.read(reinterpret_cast<char*>(&header), sizeof(header));
  if (strncmp(header.riff, "RIFF", 4) != 0 || strncmp(header.wave, "WAVE", 4) != 0) {
    printf("[AudioEngine] Invalid WAV header\n");
    return;
  }

  FmtChunk fmt{};
  DataChunk data{};
  bool foundFmt = false, foundData = false;

  while (file.good() && !foundData) {
    char chunkId[4];
    uint32_t chunkSize;
    file.read(chunkId, 4);
    file.read(reinterpret_cast<char*>(&chunkSize), 4);
    if (!file.good()) break;

    if (strncmp(chunkId, "fmt ", 4) == 0) {
      fmt.size = chunkSize;
      file.read(reinterpret_cast<char*>(&fmt.format), 2);
      file.read(reinterpret_cast<char*>(&fmt.channels), 2);
      file.read(reinterpret_cast<char*>(&fmt.sampleRate), 4);
      file.read(reinterpret_cast<char*>(&fmt.byteRate), 4);
      file.read(reinterpret_cast<char*>(&fmt.blockAlign), 2);
      file.read(reinterpret_cast<char*>(&fmt.bitsPerSample), 2);
      if (chunkSize > 16) file.seekg(chunkSize - 16, std::ios::cur);
      foundFmt = true;
    } else if (strncmp(chunkId, "data", 4) == 0) {
      data.size = chunkSize;
      foundData = true;
    } else {
      file.seekg(chunkSize, std::ios::cur);
    }
  }

  if (!foundFmt || !foundData) {
    printf("[AudioEngine] WAV missing fmt or data chunk\n");
    return;
  }

  printf("[AudioEngine] Loading WAV: %s (fmt=%d, ch=%d, sr=%d, bits=%d, bytes=%u)\n",
         wavPath, fmt.format, fmt.channels, fmt.sampleRate, fmt.bitsPerSample, data.size);
  fflush(stdout);

  // Load entire WAV into memory
  accompanimentData_.clear();

  const size_t numSamples = data.size / fmt.blockAlign;
  accompanimentData_.reserve(numSamples * 2);

  if (fmt.format == 1) { // PCM
    if (fmt.bitsPerSample == 16) {
      std::vector<int16_t> tmp(numSamples * fmt.channels);
      file.read(reinterpret_cast<char*>(tmp.data()), tmp.size() * sizeof(int16_t));
      for (size_t i = 0; i < numSamples; ++i) {
        float left  = fmt.channels >= 1 ? tmp[i * fmt.channels] / 32768.0f : 0.0f;
        float right = fmt.channels >= 2 ? tmp[i * fmt.channels + 1] / 32768.0f : left;
        accompanimentData_.push_back(left);
        accompanimentData_.push_back(right);
      }
    } else if (fmt.bitsPerSample == 24) {
      std::vector<uint8_t> tmp(numSamples * fmt.channels * 3);
      file.read(reinterpret_cast<char*>(tmp.data()), tmp.size());
      for (size_t i = 0; i < numSamples; ++i) {
        auto read24 = [&](size_t idx) -> float {
          uint8_t* p = &tmp[idx * 3];
          int32_t v = (p[0]) | (p[1] << 8) | (p[2] << 16);
          if (v & 0x800000) v |= 0xFF000000;
          return v / 8388608.0f;
        };
        float left  = fmt.channels >= 1 ? read24(i * fmt.channels) : 0.0f;
        float right = fmt.channels >= 2 ? read24(i * fmt.channels + 1) : left;
        accompanimentData_.push_back(left);
        accompanimentData_.push_back(right);
      }
    } else if (fmt.bitsPerSample == 32) {
      std::vector<int32_t> tmp(numSamples * fmt.channels);
      file.read(reinterpret_cast<char*>(tmp.data()), tmp.size() * sizeof(int32_t));
      for (size_t i = 0; i < numSamples; ++i) {
        float left  = fmt.channels >= 1 ? tmp[i * fmt.channels] / 2147483648.0f : 0.0f;
        float right = fmt.channels >= 2 ? tmp[i * fmt.channels + 1] / 2147483648.0f : left;
        accompanimentData_.push_back(left);
        accompanimentData_.push_back(right);
      }
    }
  } else if (fmt.format == 3) { // IEEE float
    if (fmt.bitsPerSample == 32) {
      std::vector<float> tmp(numSamples * fmt.channels);
      file.read(reinterpret_cast<char*>(tmp.data()), tmp.size() * sizeof(float));
      for (size_t i = 0; i < numSamples; ++i) {
        float left  = fmt.channels >= 1 ? tmp[i * fmt.channels] : 0.0f;
        float right = fmt.channels >= 2 ? tmp[i * fmt.channels + 1] : left;
        accompanimentData_.push_back(left);
        accompanimentData_.push_back(right);
      }
    }
  }

  // Resample if WAV sample rate differs from engine sample rate
  if (fmt.sampleRate != config_.sampleRate && config_.sampleRate > 0) {
    printf("[AudioEngine] Resampling: %d -> %d Hz\n", fmt.sampleRate, config_.sampleRate);
    size_t srcFrames = accompanimentData_.size() / 2;
    size_t dstFrames = static_cast<size_t>(srcFrames * static_cast<double>(config_.sampleRate) / fmt.sampleRate);
    std::vector<float> resampled(dstFrames * 2);
    double ratio = static_cast<double>(fmt.sampleRate) / config_.sampleRate;
    for (size_t i = 0; i < dstFrames; ++i) {
      double srcPos = i * ratio;
      size_t srcIdx = static_cast<size_t>(srcPos);
      double frac = srcPos - srcIdx;
      size_t idx0 = std::min(srcIdx, srcFrames - 1);
      size_t idx1 = std::min(srcIdx + 1, srcFrames - 1);
      resampled[i * 2]     = accompanimentData_[idx0 * 2]     * (1.0f - frac) + accompanimentData_[idx1 * 2]     * frac;
      resampled[i * 2 + 1] = accompanimentData_[idx0 * 2 + 1] * (1.0f - frac) + accompanimentData_[idx1 * 2 + 1] * frac;
    }
    accompanimentData_ = std::move(resampled);
    printf("[AudioEngine] Resampled: %zu -> %zu stereo frames\n", srcFrames, dstFrames);
  }

  accompanimentSampleRate_ = config_.sampleRate;
  accompanimentReadPos_.store(0);
  printf("[AudioEngine] Loaded %zu stereo frames into memory (%zu bytes)\n",
         accompanimentData_.size() / 2, accompanimentData_.size() * sizeof(float));
  fflush(stdout);
}

void AudioEngine::getRmsLevels(float* out) const {
  for (int i = 0; i < 3; ++i) {
    float val = rmsLevels_[i].load(std::memory_order_relaxed);
    out[i] = val;
  }
}

void AudioEngine::setAiCoverEnabled(bool enable) {
  if (aiCoverEnabled_.load() == enable) return;

  if (enable && running_) {
    // Start pipeline if stream is already running
    if (!aiCoverPipeline_) {
      aiCoverPipeline_ = std::make_unique<AiCoverPipeline>(config_.sampleRate, 1, config_.bufferSize);
    }
    bool ok = aiCoverPipeline_->start();
    if (!ok) {
      printf("[AudioEngine] AI Cover pipeline failed to start, keeping disabled\n");
      return;
    }
  } else if (!enable && aiCoverPipeline_) {
    aiCoverPipeline_->stop();
  }

  aiCoverEnabled_.store(enable);
  printf("[AudioEngine] AI Cover %s\n", enable ? "enabled" : "disabled");
}

long long AudioEngine::getPlaybackPositionMs() const {
  if (!paOutputStream_) return 0;
  size_t pos = accompanimentReadPos_.load(std::memory_order_relaxed);
  if (config_.sampleRate <= 0) return 0;
  return static_cast<long long>(pos * 1000.0 / config_.sampleRate);
}

AudioEngine::Stats AudioEngine::getStats() const {
  Stats s{};
  s.xrunCount = xrunCount_.load(std::memory_order_relaxed);
  s.bufferSize = config_.bufferSize;
  s.sampleRate = config_.sampleRate;

  if (paOutputStream_) {
    const PaStreamInfo* info = Pa_GetStreamInfo(paOutputStream_);
    if (info) {
      s.inputLatencyMs = info->inputLatency * 1000.0;
      s.outputLatencyMs = info->outputLatency * 1000.0;
      double bufferLatencyMs = static_cast<double>(config_.bufferSize) / config_.sampleRate * 1000.0;
      s.totalLatencyMs = s.inputLatencyMs + s.outputLatencyMs + bufferLatencyMs;
    }
  }
  return s;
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
    std::this_thread::sleep_for(std::chrono::microseconds(500));
  }

  printf("[AudioEngine] Pitch correction thread stopped\n");
}

// ============================================================
// Stream Control
// ============================================================

bool AudioEngine::startStream() {
  if (!initialized_ || running_) {
    printf("[AudioEngine] startStream: not initialized or already running\n");
    return false;
  }

  PaStreamParameters inputParams{};
  PaStreamParameters outputParams{};
#ifdef _WIN32
  PaWasapiStreamInfo wasapiInputInfo{};
  PaWasapiStreamInfo wasapiOutputInfo{};
#endif

  printf("[AudioEngine] startStream: inputDeviceId=%d, outputDeviceId=%d, sampleRate=%d\n",
         config_.inputDeviceId, config_.outputDeviceId, config_.sampleRate);

  if (config_.inputDeviceId >= 0) {
    const PaDeviceInfo* info = Pa_GetDeviceInfo(config_.inputDeviceId);
    if (info) {
      printf("[AudioEngine] Input device %d: %s, maxIn=%d, maxOut=%d, defaultRate=%f\n",
             config_.inputDeviceId, info->name, info->maxInputChannels, info->maxOutputChannels, info->defaultSampleRate);
      inputParams.device = config_.inputDeviceId;
      inputParams.channelCount = 1;
      inputParams.sampleFormat = paFloat32;
      inputParams.suggestedLatency = info->defaultLowInputLatency;
    } else {
      printf("[AudioEngine] Invalid input device %d\n", config_.inputDeviceId);
    }
#ifdef _WIN32
    if (config_.wasapiExclusive) {
      wasapiInputInfo.size = sizeof(PaWasapiStreamInfo);
      wasapiInputInfo.hostApiType = paWASAPI;
      wasapiInputInfo.version = 1;
      wasapiInputInfo.flags = paWinWasapiExclusive;
      inputParams.hostApiSpecificStreamInfo = &wasapiInputInfo;
      printf("[AudioEngine] Input WASAPI exclusive mode enabled\n");
    } else {
      inputParams.hostApiSpecificStreamInfo = nullptr;
    }
#else
    inputParams.hostApiSpecificStreamInfo = nullptr;
#endif
  }

  if (config_.outputDeviceId >= 0) {
    const PaDeviceInfo* info = Pa_GetDeviceInfo(config_.outputDeviceId);
    if (info) {
      printf("[AudioEngine] Output device %d: %s, maxIn=%d, maxOut=%d, defaultRate=%f\n",
             config_.outputDeviceId, info->name, info->maxInputChannels, info->maxOutputChannels, info->defaultSampleRate);
      outputParams.device = config_.outputDeviceId;
      outputParams.channelCount = 2;
      outputParams.sampleFormat = paFloat32;
      outputParams.suggestedLatency = info->defaultLowOutputLatency;
    } else {
      printf("[AudioEngine] Invalid output device %d\n", config_.outputDeviceId);
    }
#ifdef _WIN32
    if (config_.wasapiExclusive) {
      wasapiOutputInfo.size = sizeof(PaWasapiStreamInfo);
      wasapiOutputInfo.hostApiType = paWASAPI;
      wasapiOutputInfo.version = 1;
      wasapiOutputInfo.flags = paWinWasapiExclusive;
      outputParams.hostApiSpecificStreamInfo = &wasapiOutputInfo;
      printf("[AudioEngine] Output WASAPI exclusive mode enabled\n");
    } else {
      outputParams.hostApiSpecificStreamInfo = nullptr;
    }
#else
    outputParams.hostApiSpecificStreamInfo = nullptr;
#endif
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

  if (err != paNoError && config_.inputDeviceId >= 0) {
    printf("[AudioEngine] Pa_OpenStream failed with input: %s, trying output-only...\n", Pa_GetErrorText(err));
    fflush(stdout);
    err = Pa_OpenStream(
      &paOutputStream_,
      nullptr,
      config_.outputDeviceId >= 0 ? &outputParams : nullptr,
      config_.sampleRate,
      config_.bufferSize,
      paClipOff,
      paOutputCallback,
      this
    );
  }

  if (err != paNoError) {
    printf("[AudioEngine] Pa_OpenStream failed: %s\n", Pa_GetErrorText(err));
    fflush(stdout);
    return false;
  }

  err = Pa_StartStream(paOutputStream_);
  if (err != paNoError) {
    printf("[AudioEngine] Pa_StartStream failed: %s\n", Pa_GetErrorText(err));
    fflush(stdout);
    Pa_CloseStream(paOutputStream_);
    paOutputStream_ = nullptr;
    return false;
  }

  // Reset xrun counter on start
  xrunCount_.store(0, std::memory_order_relaxed);

  // Reset accompaniment read position
  accompanimentReadPos_.store(0);

  // Start pitch correction thread
  pitchThreadRunning_ = true;
  pitchThread_ = std::thread(&AudioEngine::pitchCorrectionLoop, this);

  // Start AI Cover pipeline if enabled
  if (aiCoverEnabled_.load()) {
    if (!aiCoverPipeline_) {
      aiCoverPipeline_ = std::make_unique<AiCoverPipeline>(config_.sampleRate, 1, config_.bufferSize);
    }
    aiCoverPipeline_->start();
  }

  running_ = true;
  printf("[AudioEngine] Stream started (sampleRate=%d, bufferSize=%d, exclusive=%s, aiCover=%s)\n",
         config_.sampleRate, config_.bufferSize,
         config_.wasapiExclusive ? "true" : "false",
         aiCoverEnabled_.load() ? "enabled" : "disabled");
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

  // Stop AI Cover pipeline
  if (aiCoverPipeline_) {
    aiCoverPipeline_->stop();
  }

  running_ = false;
  printf("[AudioEngine] Stream stopped\n");
}

// ============================================================
// PortAudio Callback (Real-time audio thread)
// CRITICAL: No blocking operations, no memory allocation, no I/O
// ============================================================

static inline float computeRmsDb(const float* data, size_t count) {
  if (count == 0) return -99.0f;
  float sum = 0.0f;
  for (size_t i = 0; i < count; ++i) {
    sum += data[i] * data[i];
  }
  float rms = std::sqrt(sum / count);
  if (rms < 1e-6f) return -99.0f;
  return 20.0f * std::log10(rms);
}

int AudioEngine::paOutputCallback(const void* inputBuffer, void* outputBuffer,
                                   unsigned long framesPerBuffer,
                                   const PaStreamCallbackTimeInfo* timeInfo,
                                   PaStreamCallbackFlags statusFlags,
                                   void* userData) {
  (void)timeInfo;
  auto* engine = static_cast<AudioEngine*>(userData);
  const float* in = static_cast<const float*>(inputBuffer);
  float* out = static_cast<float*>(outputBuffer);

  // XRUN handling and statistics
  if (statusFlags & (paInputUnderflow | paInputOverflow | paOutputUnderflow | paOutputOverflow)) {
    engine->xrunCount_.fetch_add(1, std::memory_order_relaxed);
  }
  if (statusFlags & paInputUnderflow) {
    if (engine->micRing_) engine->micRing_->clear();
  }
  if (statusFlags & paOutputUnderflow) {
    if (out) std::fill(out, out + framesPerBuffer * 2, 0.0f);
    return paContinue;
  }

  // 1. Write microphone input to micRing (for pitch correction thread)
  //    Apply noise gate: if input energy < threshold, output silence
  if (in && engine->micRing_) {
    float gateThreshDb = engine->noiseGateThresholdDb_.load(std::memory_order_relaxed);
    float inputRmsDb = computeRmsDb(in, framesPerBuffer);

    // Smooth envelope follower for gate (attack ~1ms, release ~50ms)
    float target = (inputRmsDb > gateThreshDb) ? 1.0f : 0.0f;
    float coeff = (target > engine->noiseGateEnvelope_) ? 0.9f : 0.995f;
    engine->noiseGateEnvelope_ = engine->noiseGateEnvelope_ * coeff + target * (1.0f - coeff);

    bool gateOpen = engine->noiseGateEnvelope_ > 0.01f;
    engine->noiseGateOpen_.store(gateOpen, std::memory_order_relaxed);

    if (gateOpen) {
      // Gate open: pass audio with envelope gain for smooth transitions
      float gain = engine->noiseGateEnvelope_;
      float gatedBuf[256];
      for (unsigned long i = 0; i < framesPerBuffer && i < 256; i++) {
        gatedBuf[i] = in[i] * gain;
      }
      engine->micRing_->write(gatedBuf, framesPerBuffer);
    } else {
      // Gate closed: write silence
      float silence[256] = {};
      engine->micRing_->write(silence, framesPerBuffer);
    }
  }

  // 2. Mix output: corrected vocal + accompaniment + AI cover
  if (out) {
    float* mix = out;
    std::fill(mix, mix + framesPerBuffer * 2, 0.0f);

    // Debug: count callbacks
    static int g_cbCount = 0;
    if (++g_cbCount % 1000 == 0) {
      printf("[AudioEngine] Callback #%d: frames=%lu, accPos=%zu, accTotal=%zu\n",
             g_cbCount, framesPerBuffer,
             engine->accompanimentReadPos_.load(),
             engine->accompanimentData_.size() / 2);
      fflush(stdout);
    }

    // Track 0: Corrected vocal (mono -> stereo)
    float vocalBuf[256] = {};
    size_t vocalRead = engine->correctedRing_->read(vocalBuf, framesPerBuffer);
    float vocalVol = engine->trackVolumes_[0];
    for (unsigned long i = 0; i < framesPerBuffer; i++) {
      float s = (i < vocalRead) ? vocalBuf[i] * vocalVol : 0.0f;
      mix[i * 2]     += s;
      mix[i * 2 + 1] += s;
    }
    engine->rmsLevels_[0].store(computeRmsDb(vocalBuf, vocalRead), std::memory_order_relaxed);

    // Track 1: Accompaniment (stereo, from memory)
    float accVol = engine->trackVolumes_[1];
    float accMono[256] = {};
    size_t accPos = engine->accompanimentReadPos_.load(std::memory_order_relaxed);
    size_t accTotal = engine->accompanimentData_.size() / 2;
    size_t accRead = 0;
    for (unsigned long i = 0; i < framesPerBuffer; i++) {
      if (accPos < accTotal) {
        float left  = engine->accompanimentData_[accPos * 2] * accVol;
        float right = engine->accompanimentData_[accPos * 2 + 1] * accVol;
        mix[i * 2]     += left;
        mix[i * 2 + 1] += right;
        accMono[i] = (left + right) * 0.5f;
        accPos++;
        accRead++;
      }
    }
    engine->accompanimentReadPos_.store(accPos, std::memory_order_relaxed);
    engine->rmsLevels_[1].store(computeRmsDb(accMono, accRead), std::memory_order_relaxed);

    // Track 2: AI Cover (mono -> stereo)
    float coverBuf[256] = {};
    size_t coverRead = 0;
    if (engine->aiCoverEnabled_.load() && engine->aiCoverPipeline_) {
      // Feed corrected vocal to AI pipeline
      engine->aiCoverPipeline_->sendInput(vocalBuf, vocalRead);
      // Read AI-processed audio from pipeline
      coverRead = engine->aiCoverPipeline_->receiveOutput(coverBuf, framesPerBuffer);
    } else {
      coverRead = engine->aiCoverRing_->read(coverBuf, framesPerBuffer);
    }
    float coverVol = engine->trackVolumes_[2];
    for (unsigned long i = 0; i < framesPerBuffer; i++) {
      float s = (i < coverRead) ? coverBuf[i] * coverVol : 0.0f;
      mix[i * 2]     += s;
      mix[i * 2 + 1] += s;
    }
    engine->rmsLevels_[2].store(computeRmsDb(coverBuf, coverRead), std::memory_order_relaxed);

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
