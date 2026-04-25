#include "pitch_corrector.h"
#include <cmath>
#include <cstring>
#include <algorithm>

// TODO: After compiling aubio and Rubber Band locally, uncomment these:
// #include <aubio/aubio.h>
// #include <rubberband/RubberBandStretcher.h>

namespace songger {

static const float NOTES[12] = {
  261.63f,  // C4
  277.18f,  // C#4
  293.66f,  // D4
  311.13f,  // D#4
  329.63f,  // E4
  349.23f,  // F4
  369.99f,  // F#4
  392.00f,  // G4
  415.30f,  // G#4
  440.00f,  // A4
  466.16f,  // A#4
  493.88f   // B4
};

PitchCorrector::PitchCorrector(int sampleRate, int bufferSize)
  : sampleRate_(sampleRate), bufferSize_(bufferSize) {
  processBuf_.resize(bufferSize);
}

PitchCorrector::~PitchCorrector() {
  shutdown();
}

bool PitchCorrector::init() {
  // TODO: Phase 2 - Initialize aubio pitch detector
  // aubioPitch_ = new_aubio_pitch("yin", bufferSize_, bufferSize_ / 4, sampleRate_);
  // aubioInput_ = new_fvec(bufferSize_);
  // aubioOutput_ = new_fvec(1);

  // TODO: Phase 2 - Initialize Rubber Band R2 stretcher
  // rbStretcher_ = new RubberBand::RubberBandStretcher(
  //   sampleRate_, 1,
  //   RubberBand::RubberBandStretcher::OptionProcessRealTime |
  //   RubberBand::RubberBandStretcher::OptionPitchHighQuality
  // );

  printf("[PitchCorrector] init(sampleRate=%d, bufferSize=%d) - STUB\n",
         sampleRate_, bufferSize_);
  return true;
}

void PitchCorrector::shutdown() {
  // TODO: cleanup aubio / Rubber Band
  printf("[PitchCorrector] shutdown()\n");
}

void PitchCorrector::setIntensity(float intensity) {
  intensity_ = std::clamp(intensity, 0.0f, 1.0f);
}

void PitchCorrector::setScaleType(ScaleType type) {
  scaleType_ = type;
}

void PitchCorrector::setTranspose(int semitones) {
  transpose_ = std::clamp(semitones, -12, 12);
}

void PitchCorrector::setCustomScale(const bool notes[12]) {
  for (int i = 0; i < 12; i++) {
    customScale_[i] = notes[i];
  }
}

void PitchCorrector::process(const float* input, float* output, size_t frames) {
  // STUB: bypass mode - copy input to output
  // TODO: Phase 2 - Real implementation:
  // 1. Run aubio YIN pitch detection on input
  // 2. Quantize detected pitch to target scale
  // 3. Calculate pitch shift ratio (target / detected)
  // 4. Run Rubber Band pitch shift
  // 5. Crossfade based on intensity

  if (intensity_ <= 0.0f || frames == 0) {
    std::memcpy(output, input, frames * sizeof(float));
    return;
  }

  // Placeholder: just copy with slight delay simulation
  std::memcpy(output, input, frames * sizeof(float));

  // Update metrics (fake values for now)
  currentPitchHz_ = 440.0f;
  targetPitchHz_ = 440.0f;
  currentDeviationCents_ = 0.0f;
}

float PitchCorrector::freqToMidi(float freq) const {
  if (freq <= 0.0f) return 0.0f;
  return 69.0f + 12.0f * std::log2(freq / 440.0f);
}

float PitchCorrector::midiToFreq(float midi) const {
  return 440.0f * std::pow(2.0f, (midi - 69.0f) / 12.0f);
}

float PitchCorrector::quantizePitch(float pitchHz) const {
  if (pitchHz <= 0.0f) return pitchHz;

  float midi = freqToMidi(pitchHz);
  int note = static_cast<int>(std::round(midi)) % 12;
  if (note < 0) note += 12;

  switch (scaleType_) {
    case ScaleType::CHROMATIC:
      // No quantization
      break;
    case ScaleType::C_MAJOR:
      // C major: C D E F G A B (0, 2, 4, 5, 7, 9, 11)
      {
        static const bool MAJOR[12] = {true, false, true, false, true, true, false, true, false, true, false, true};
        if (!MAJOR[note]) {
          // Snap to nearest major note
          int down = note, up = note;
          while (down >= 0 && !MAJOR[down]) down--;
          while (up < 12 && !MAJOR[up]) up++;
          int nearest = (note - down <= up - note) ? down : up;
          midi = std::round(midi) + (nearest - note);
        }
      }
      break;
    case ScaleType::A_MINOR:
      // A minor: A B C D E F G (9, 11, 0, 2, 4, 5, 7)
      {
        static const bool MINOR[12] = {true, false, true, false, true, true, false, true, false, true, false, true};
        if (!MINOR[note]) {
          int down = note, up = note;
          while (down >= 0 && !MINOR[down]) down--;
          while (up < 12 && !MINOR[up]) up++;
          int nearest = (note - down <= up - note) ? down : up;
          midi = std::round(midi) + (nearest - note);
        }
      }
      break;
    case ScaleType::CUSTOM:
      if (!customScale_[note]) {
        int down = note, up = note;
        while (down >= 0 && !customScale_[down]) down--;
        while (up < 12 && !customScale_[up]) up++;
        int nearest = (note - down <= up - note) ? down : up;
        midi = std::round(midi) + (nearest - note);
      }
      break;
  }

  // Apply transpose
  midi += transpose_;

  return midiToFreq(midi);
}

int PitchCorrector::freqToNoteIndex(float freq) const {
  if (freq <= 0.0f) return -1;
  float midi = freqToMidi(freq);
  int note = static_cast<int>(std::round(midi)) % 12;
  if (note < 0) note += 12;
  return note;
}

} // namespace songger
