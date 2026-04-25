# bridge.dll API 文档

## 概述

`bridge.dll` 是 Songger 音频管道的原生 C++ 动态链接库，封装了 PortAudio、aubio、Rubber Band 的实时音频处理能力。对外暴露 **C 接口（extern "C"）**，确保与 Node.js 的 `koffi` FFI 库兼容。

## 编译

```powershell
cd electron/bridge
cmake -S . -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
```

输出：`build/bin/Release/bridge.dll`

## Node.js 调用示例（koffi）

```javascript
const koffi = require('koffi')
const bridge = koffi.load('./bridge.dll')

const audio_init = bridge.func('int audio_init(int sampleRate, int bufferSize)')
audio_init(44100, 128)
```

## 接口列表

### 初始化与设备管理

| 函数 | 签名 | 说明 |
|---|---|---|
| `audio_init` | `int audio_init(int sampleRate, int bufferSize)` | 初始化音频系统 |
| `audio_enumerate_devices` | `int audio_enumerate_devices(DeviceInfo* out, int maxCount)` | 枚举设备，返回实际数量 |
| `audio_set_input_device` | `int audio_set_input_device(int deviceId)` | 设置输入设备 |
| `audio_set_output_device` | `int audio_set_output_device(int deviceId)` | 设置输出设备 |
| `audio_start` | `void audio_start(void)` | 启动音频流 |
| `audio_stop` | `void audio_stop(void)` | 停止音频流 |

### 修音参数

| 函数 | 签名 | 说明 |
|---|---|---|
| `set_pitch_correction` | `void set_pitch_correction(float intensity, int scaleType)` | intensity: 0-1 |
| `set_transpose` | `void set_transpose(int semitones)` | ±12 |

### 混音控制

| 函数 | 签名 | 说明 |
|---|---|---|
| `set_track_volume` | `void set_track_volume(int trackId, float volume)` | trackId: 0=人声 1=伴奏 2=跟唱 |
| `load_accompaniment` | `void load_accompaniment(const char* wavPath)` | 加载伴奏 WAV |
| `set_delay_compensation` | `void set_delay_compensation(int trackId, int ms)` | 延迟补偿（毫秒） |

### 时钟与回调

| 函数 | 签名 | 说明 |
|---|---|---|
| `get_playback_position_ms` | `long long get_playback_position_ms(void)` | 当前播放位置 |
| `set_device_change_callback` | `void set_device_change_callback(void (*cb)(int event))` | 设备变更通知 |
| `set_time_callback` | `void set_time_callback(void (*cb)(long long posMs))` | 时钟回调（16ms间隔） |

## 数据结构

```c
typedef struct {
  int id;
  char name[256];
  int maxInputChannels;
  int maxOutputChannels;
  double defaultSampleRate;
  int isDefaultInput;
  int isDefaultOutput;
} DeviceInfo;
```
