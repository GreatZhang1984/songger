#include "ring_buffer.h"
#include <algorithm>
#include <cmath>

namespace songger {

RingBuffer::RingBuffer(size_t capacityFrames, size_t channels)
  : channels_(channels) {
  // capacity 必须是 2 的幂
  size_t pow2 = 1;
  while (pow2 < capacityFrames) pow2 <<= 1;
  capacity_ = pow2;
  mask_ = capacity_ - 1;
  buffer_.resize(capacity_ * channels_);
}

size_t RingBuffer::write(const float* data, size_t frames) {
  const size_t writeIdx = writeIndex_.load(std::memory_order_relaxed);
  const size_t readIdx = readIndex_.load(std::memory_order_acquire);

  size_t available = capacity_ - (writeIdx - readIdx);
  size_t toWrite = std::min(frames, available);

  if (toWrite == 0) {
    // 溢出保护：丢弃最旧帧（覆盖写入）
    // Phase 2 实际运行时可根据策略选择阻塞或丢弃
    return 0;
  }

  size_t pos = writeIdx & mask_;
  size_t firstPart = std::min(toWrite, capacity_ - pos);

  // 第一段：从 pos 到缓冲区末尾
  std::copy(data, data + firstPart * channels_, &buffer_[pos * channels_]);
  // 第二段：从缓冲区开头继续
  if (toWrite > firstPart) {
    std::copy(data + firstPart * channels_,
              data + toWrite * channels_,
              &buffer_[0]);
  }

  writeIndex_.store(writeIdx + toWrite, std::memory_order_release);
  return toWrite;
}

size_t RingBuffer::read(float* data, size_t frames) {
  const size_t readIdx = readIndex_.load(std::memory_order_relaxed);
  const size_t writeIdx = writeIndex_.load(std::memory_order_acquire);

  size_t available = writeIdx - readIdx;
  size_t toRead = std::min(frames, available);

  if (toRead == 0) {
    // 下溢：输出静音
    std::fill(data, data + frames * channels_, 0.0f);
    return 0;
  }

  size_t pos = readIdx & mask_;
  size_t firstPart = std::min(toRead, capacity_ - pos);

  // 第一段
  std::copy(&buffer_[pos * channels_],
            &buffer_[(pos + firstPart) * channels_],
            data);
  // 第二段
  if (toRead > firstPart) {
    std::copy(&buffer_[0],
            &buffer_[(toRead - firstPart) * channels_],
            data + firstPart * channels_);
  }

  // 未读满的部分补静音
  if (toRead < frames) {
    std::fill(data + toRead * channels_, data + frames * channels_, 0.0f);
  }

  readIndex_.store(readIdx + toRead, std::memory_order_release);
  return toRead;
}

size_t RingBuffer::readableFrames() const {
  return writeIndex_.load(std::memory_order_acquire)
       - readIndex_.load(std::memory_order_acquire);
}

size_t RingBuffer::writableFrames() const {
  return capacity_ - readableFrames();
}

void RingBuffer::clear() {
  writeIndex_.store(0, std::memory_order_release);
  readIndex_.store(0, std::memory_order_release);
  std::fill(buffer_.begin(), buffer_.end(), 0.0f);
}

} // namespace songger
