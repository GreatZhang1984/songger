#pragma once

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace songger {

/**
 * SPSC Lock-free Ring Buffer
 * 单生产者单消费者无锁环形缓冲区
 * 
 * 设计要点：
 * - capacity 必须是 2 的幂，利用位运算实现模运算
 * - writeIndex 仅由生产者线程写入，消费者线程读取
 * - readIndex 仅由消费者线程写入，生产者线程读取
 * - 内存序：生产者 writeIndex 用 release，消费者读 writeIndex 用 acquire
 */
class RingBuffer {
public:
  explicit RingBuffer(size_t capacityFrames, size_t channels = 1);
  ~RingBuffer() = default;

  // 禁止拷贝
  RingBuffer(const RingBuffer&) = delete;
  RingBuffer& operator=(const RingBuffer&) = delete;

  /**
   * 写入音频帧
   * @param data 输入数据指针（interleaved 格式）
   * @param frames 要写入的帧数
   * @return 实际写入的帧数
   */
  size_t write(const float* data, size_t frames);

  /**
   * 读取音频帧
   * @param data 输出数据指针
   * @param frames 要读取的帧数
   * @return 实际读取的帧数
   */
  size_t read(float* data, size_t frames);

  /**
   * 查看可读帧数（不消费）
   */
  size_t readableFrames() const;

  /**
   * 查看可写帧数
   */
  size_t writableFrames() const;

  /**
   * 清空缓冲区
   */
  void clear();

  size_t capacity() const { return capacity_; }

private:
  size_t capacity_;           // 容量（2 的幂）
  size_t mask_;               // capacity_ - 1，用于位运算模
  size_t channels_;           // 通道数
  std::vector<float> buffer_; // 音频数据缓冲区

  alignas(64) std::atomic<size_t> writeIndex_{0};
  alignas(64) std::atomic<size_t> readIndex_{0};
};

} // namespace songger
