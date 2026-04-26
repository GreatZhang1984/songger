#include "bridge.h"
#include "audio_engine.h"
#include <cstdio>
#include <memory>

namespace {
  std::unique_ptr<songger::AudioEngine> g_engine;
}

extern "C" {

int audio_init(int sampleRate, int bufferSize) {
  if (!g_engine) {
    g_engine = std::make_unique<songger::AudioEngine>();
  }
  // Preserve existing device config and accompaniment data
  int savedInput = g_engine->getConfig().inputDeviceId;
  int savedOutput = g_engine->getConfig().outputDeviceId;
  bool savedExclusive = g_engine->getConfig().wasapiExclusive;

  g_engine->shutdown();
  songger::AudioEngineConfig config;
  config.sampleRate = sampleRate;
  config.bufferSize = bufferSize;
  config.inputDeviceId = savedInput;
  config.outputDeviceId = savedOutput;
  config.wasapiExclusive = savedExclusive;
  return g_engine->init(config) ? 0 : -1;
}

int audio_enumerate_devices(DeviceInfo* out, int maxCount) {
  if (!g_engine) {
    printf("[bridge] audio_enumerate_devices: engine not initialized\n");
    return 0;
  }

  auto devices = g_engine->enumerateDevices();
  int count = static_cast<int>(devices.size());
  if (out && maxCount > 0) {
    int toCopy = (count < maxCount) ? count : maxCount;
    for (int i = 0; i < toCopy; i++) {
      out[i] = devices[i];
    }
  }
  printf("[bridge] audio_enumerate_devices: returning %d devices\n", count);
  return count;
}

int audio_set_input_device(int deviceId) {
  if (!g_engine) return -1;
  return g_engine->setInputDevice(deviceId) ? 0 : -1;
}

int audio_set_output_device(int deviceId) {
  if (!g_engine) return -1;
  return g_engine->setOutputDevice(deviceId) ? 0 : -1;
}

void audio_set_wasapi_exclusive(int enable) {
  if (!g_engine) return;
  g_engine->setWasapiExclusive(enable != 0);
  printf("[bridge] audio_set_wasapi_exclusive(%d)\n", enable);
}

int audio_start(void) {
  if (g_engine) {
    bool ok = g_engine->startStream();
    printf("[bridge] audio_start() -> %s\n", ok ? "OK" : "FAILED");
    fflush(stdout);
    return ok ? 0 : -1;
  }
  return -1;
}

void audio_stop(void) {
  if (g_engine) {
    g_engine->stopStream();
    printf("[bridge] audio_stop()\n");
  }
}

void set_pitch_correction(float intensity, int scaleType) {
  if (g_engine) g_engine->setPitchCorrection(intensity, scaleType);
}

void set_transpose(int semitones) {
  if (g_engine) g_engine->setTranspose(semitones);
}

void set_track_volume(int trackId, float volume) {
  if (g_engine) g_engine->setTrackVolume(trackId, volume);
}

void load_accompaniment(const char* wavPath) {
  printf("[bridge] load_accompaniment called, g_engine=%p\n", (void*)g_engine.get());
  fflush(stdout);
  if (g_engine) {
    g_engine->loadAccompaniment(wavPath);
  } else {
    printf("[bridge] load_accompaniment: g_engine is null!\n");
    fflush(stdout);
  }
}

void set_delay_compensation(int trackId, int ms) {
  if (g_engine) g_engine->setDelayCompensation(trackId, ms);
}

long long get_playback_position_ms(void) {
  if (!g_engine) return 0;
  return g_engine->getPlaybackPositionMs();
}

void get_rms_levels(float* levels) {
  if (!g_engine || !levels) return;
  g_engine->getRmsLevels(levels);
}

void get_audio_stats(AudioStats* out) {
  if (!g_engine || !out) return;
  auto stats = g_engine->getStats();
  out->xrunCount = stats.xrunCount;
  out->inputLatencyMs = stats.inputLatencyMs;
  out->outputLatencyMs = stats.outputLatencyMs;
  out->totalLatencyMs = stats.totalLatencyMs;
  out->bufferSize = stats.bufferSize;
  out->sampleRate = stats.sampleRate;
}

void set_ai_cover_enabled(int enable) {
  if (!g_engine) return;
  g_engine->setAiCoverEnabled(enable != 0);
  printf("[bridge] set_ai_cover_enabled(%d)\n", enable);
}

void set_noise_gate_threshold(float thresholdDb) {
  if (!g_engine) return;
  g_engine->setNoiseGateThreshold(thresholdDb);
  printf("[bridge] set_noise_gate_threshold(%.1f dB)\n", thresholdDb);
}

void set_device_change_callback(void (*cb)(int event)) {
  (void)cb;
  // TODO: Implement device change notification via Pa_SetStreamFinishedCallback
  // or poll in main thread.
}

void set_time_callback(void (*cb)(long long posMs)) {
  (void)cb;
  // NOTE: Real-time callback to JS is forbidden in PortAudio callback.
  // The main thread polls get_playback_position_ms() instead.
}

} // extern "C"
