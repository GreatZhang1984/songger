#include "pitch_corrector.h"
#include <cmath>
#include <cstring>
#include <algorithm>

#include <aubio.h>
#include <rubberband/RubberBandStretcher.h>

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
  // aubio YIN pitch detector: analysis window 1024, hop = bufferSize
  aubioPitch_ = new_aubio_pitch("yin", 1024, bufferSize_, sampleRate_);
  if (!aubioPitch_) {
    printf("[PitchCorrector] Failed to create aubio pitch detector\n");
    return false;
  }
  aubio_pitch_set_unit(aubioPitch_, "Hz");
  aubio_pitch_set_silence(aubioPitch_, -40.0f);

  aubioInput_ = new_fvec(bufferSize_);
  aubioOutput_ = new_fvec(1);

  // Rubber Band real-time pitch shifter (mono)
  rbStretcher_ = new RubberBand::RubberBandStretcher(
    static_cast<size_t>(sampleRate_),
    1,  // channels
    RubberBand::RubberBandStretcher::OptionProcessRealTime |
    RubberBand::RubberBandStretcher::OptionPitchHighQuality
  );
  if (!rbStretcher_) {
    printf("[PitchCorrector] Failed to create RubberBand stretcher\n");
    return false;
  }
  rbStretcher_->setPitchScale(1.0);

  printf("[PitchCorrector] init(sampleRate=%d, bufferSize=%d) OK\n",
         sampleRate_, bufferSize_);
  return true;
}

void PitchCorrector::shutdown() {
  if (aubioPitch_) {
    del_aubio_pitch(aubioPitch_);
    aubioPitch_ = nullptr;
  }
  if (aubioInput_) {
    del_fvec(aubioInput_);
    aubioInput_ = nullptr;
  }
  if (aubioOutput_) {
    del_fvec(aubioOutput_);
    aubioOutput_ = nullptr;
  }
  if (rbStretcher_) {
    delete rbStretcher_;
    rbStretcher_ = nullptr;
  }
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
  if (intensity_ <= 0.0f || frames == 0 || !aubioPitch_ || !rbStretcher_) {
    std::memcpy(output, input, frames * sizeof(float));
    return;
  }

  // 1. Feed input to aubio pitch detector (hop_size = bufferSize_)
  for (size_t i = 0; i < frames; ++i) {
    aubioInput_->data[i] = input[i];
  }
  aubio_pitch_do(aubioPitch_, aubioInput_, aubioOutput_);

  float detectedHz = aubioOutput_->data[0];
  float confidence = aubio_pitch_get_confidence(aubioPitch_);
  currentPitchHz_ = detectedHz;

  // 2. Determine target pitch
  float targetHz = detectedHz;
  if (confidence > 0.35f && detectedHz > 0.0f) {
    targetHz = quantizePitch(detectedHz);
  }
  targetPitchHz_ = targetHz;

  // 3. Calculate pitch shift ratio
  float pitchScale = 1.0f;
  if (detectedHz > 0.0f && targetHz > 0.0f) {
    pitchScale = targetHz / detectedHz;
  }
  // Apply transpose
  pitchScale *= std::pow(2.0f, transpose_ / 12.0f);

  // Clamp to reasonable range (-12 to +12 semitones effective)
  pitchScale = std::clamp(pitchScale, 0.5f, 2.0f);

  currentDeviationCents_ = 1200.0f * std::log2(pitchScale);

  // 4. Set Rubber Band pitch scale
  rbStretcher_->setPitchScale(pitchScale);

  // 5. Process through Rubber Band
  const float* inPtrs[1] = { input };
  rbStretcher_->process(inPtrs, static_cast<int>(frames), false);

  // 6. Retrieve output
  float* outPtrs[1] = { output };
  size_t retrieved = rbStretcher_->retrieve(outPtrs, static_cast<int>(frames));
  if (retrieved < frames) {
    std::fill(output + retrieved, output + frames, 0.0f);
  }

  // 7. Crossfade based on intensity
  for (size_t i = 0; i < frames; ++i) {
    output[i] = input[i] * (1.0f - intensity_) + output[i] * intensity_;
  }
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
