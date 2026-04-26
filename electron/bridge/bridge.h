#pragma once

#ifdef __cplusplus
extern "C" {
#endif

#ifdef _WIN32
  #ifdef BRIDGE_EXPORTS
    #define BRIDGE_API __declspec(dllexport)
  #else
    #define BRIDGE_API __declspec(dllimport)
  #endif
#else
  #define BRIDGE_API
#endif

typedef struct {
  int id;
  char name[256];
  int maxInputChannels;
  int maxOutputChannels;
  double defaultSampleRate;
  int isDefaultInput;
  int isDefaultOutput;
} DeviceInfo;

BRIDGE_API int  audio_init(int sampleRate, int bufferSize);
BRIDGE_API int  audio_enumerate_devices(DeviceInfo* out, int maxCount);
BRIDGE_API int  audio_set_input_device(int deviceId);
BRIDGE_API int  audio_set_output_device(int deviceId);
BRIDGE_API void audio_set_wasapi_exclusive(int enable);
BRIDGE_API int  audio_start(void);
BRIDGE_API void audio_stop(void);

BRIDGE_API void set_pitch_correction(float intensity, int scaleType);
BRIDGE_API void set_transpose(int semitones);

BRIDGE_API void set_track_volume(int trackId, float volume);
BRIDGE_API void load_accompaniment(const char* wavPath);
BRIDGE_API void set_delay_compensation(int trackId, int ms);

BRIDGE_API long long get_playback_position_ms(void);

BRIDGE_API void get_rms_levels(float* levels); // levels[3]

typedef struct {
  int xrunCount;
  double inputLatencyMs;
  double outputLatencyMs;
  double totalLatencyMs;
  int bufferSize;
  int sampleRate;
} AudioStats;

BRIDGE_API void get_audio_stats(AudioStats* out);

BRIDGE_API void set_ai_cover_enabled(int enable);

BRIDGE_API void set_noise_gate_threshold(float thresholdDb);

BRIDGE_API void set_device_change_callback(void (*cb)(int event));
BRIDGE_API void set_time_callback(void (*cb)(long long posMs));

#ifdef __cplusplus
}
#endif
