#pragma once

#include <cstddef>
#include <vector>

// Forward declarations for aubio / Rubber Band
// Actual headers included in .cpp after local compilation
struct aubio_pitch_t;
struct aubio_fvec_t;
struct RubberBandStretcher;

namespace songger {

enum class ScaleType {
  CHROMATIC = 0,
  C_MAJOR = 1,
  A_MINOR = 2,
  CUSTOM = 3
};

/**
 * PitchCorrector
 * Real-time pitch detection (aubio YIN) + pitch shifting (Rubber Band R2)
 *
 * Threading model:
 * - Created/destroyed on main thread
 * - process() called on dedicated pitch-correction thread (NOT PortAudio callback)
 * - Reads from micRing, writes to correctedRing
 */
class PitchCorrector {
public:
  PitchCorrector(int sampleRate, int bufferSize);
  ~PitchCorrector();

  bool init();
  void shutdown();

  void setIntensity(float intensity);      // 0.0 = bypass, 1.0 = full correction
  void setScaleType(ScaleType type);
  void setTranspose(int semitones);        // +/- 12
  void setCustomScale(const bool notes[12]); // Which semitones are allowed (C=0)

  /**
   * Process one buffer of audio
   * @param input  Mono float buffer, length = bufferSize
   * @param output Mono float buffer, length = bufferSize (can alias input)
   */
  void process(const float* input, float* output, size_t frames);

  // Metrics for UI display
  float getCurrentPitchHz() const { return currentPitchHz_; }
  float getTargetPitchHz() const { return targetPitchHz_; }
  float getCurrentDeviationCents() const { return currentDeviationCents_; }

private:
  int sampleRate_;
  int bufferSize_;

  float intensity_ = 0.5f;
  ScaleType scaleType_ = ScaleType::CHROMATIC;
  int transpose_ = 0;
  bool customScale_[12] = {true};

  // aubio objects
  aubio_pitch_t* aubioPitch_ = nullptr;
  aubio_fvec_t* aubioInput_ = nullptr;
  aubio_fvec_t* aubioOutput_ = nullptr;

  // Rubber Band stretcher
  RubberBandStretcher* rbStretcher_ = nullptr;

  // Metrics
  float currentPitchHz_ = 0.0f;
  float targetPitchHz_ = 0.0f;
  float currentDeviationCents_ = 0.0f;

  // Internal buffers
  std::vector<float> processBuf_;

  float freqToMidi(float freq) const;
  float midiToFreq(float midi) const;
  float quantizePitch(float pitchHz) const;
  int freqToNoteIndex(float freq) const;
};

} // namespace songger
