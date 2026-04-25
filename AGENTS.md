# Songger - Agent 开发指南

## 项目概述

Songger 是一款 Windows 专属的 AI 修音/代唱/跟唱直播助手。
- **技术栈**: Electron 34 + Vue 3 + C++ (PortAudio/aubio/Rubber Band) + Python AI (Demucs/GPT-SoVITS/RVC)
- **FFI**: koffi（替代废弃的 node-ffi-napi）
- **构建**: electron-builder + CMake + VS2022/2026

## 项目结构

```
songger/
├── electron/
│   ├── main.ts              # 入口，IPC handler，bridge.dll 加载
│   ├── preload.ts           # 安全沙箱白名单
│   ├── core/
│   │   ├── StorageManager.ts
│   │   ├── ConfigManager.ts
│   │   ├── AIProcessManager.ts    # AI 子进程 + GPU 互斥锁
│   │   ├── LyricService.ts        # lrclib → 网易云 → 手动
│   │   ├── ProjectManager.ts
│   │   ├── Logger.ts
│   │   └── ModelDownloader.ts
│   └── bridge/              # C++ DLL
│       ├── bridge.h         # C API（koffi 兼容）
│       ├── bridge.cpp       # DLL 入口
│       ├── ring_buffer.h/.cpp      # SPSC 无锁环形缓冲区
│       ├── audio_engine.h/.cpp     # PortAudio + 混音 + 时钟
│       ├── pitch_corrector.h/.cpp  # aubio + Rubber Band 修音
│       ├── CMakeLists.txt
│       └── deps/
│           ├── portaudio/   # git submodule (已就绪)
│           ├── aubio/       # git submodule (需本地编译)
│           └── rubberband/  # git submodule (需本地编译)
├── src/                     # Vue 渲染进程
│   ├── views/               # Home / Settings / Onboarding / Singing
│   ├── components/
│   │   ├── flow/            # SongImporter / SeparationProgress / VoiceCloneWizard
│   │   ├── DeviceSelector.vue
│   │   ├── VUMeter.vue
│   │   ├── LyricDisplay.vue
│   │   ├── FullscreenLyric.vue
│   │   └── ToastNotification.vue
│   ├── stores/              # audioStore / aiStore / lyricsStore / projectStore
│   ├── router/
│   └── types/
├── ai-services/             # Python AI 启动脚本
│   ├── demucs_service.py
│   ├── gptsovits_service.py
│   ├── rvc_service.py
│   └── requirements.txt
├── docs/
│   └── 本地开发环境指南.md
├── scripts/
│   └── install-vs2022.ps1
├── package.json
├── vite.config.ts
└── .github/workflows/ci.yml
```

## 已完成（服务器环境）

| 模块 | 状态 | 说明 |
|---|---|---|
| Electron + Vue 3 骨架 | ✅ | 热重载、路由、Pinia、TypeScript |
| IPC 安全沙箱 | ✅ | audio/ai/lyric/project/system 全部通道 |
| UI 全部页面 | ✅ | 首页、设置、向导、演唱流程、歌词、Toast |
| StorageManager / ConfigManager | ✅ | %APPDATA%/Songger/ 目录 + 配置读写 |
| AIProcessManager | ✅ | 子进程启停、健康检查、崩溃重启、GPU 互斥 |
| LyricService | ✅ | lrclib.net → 网易云 → 手动三级策略 |
| ProjectManager | ✅ | 项目 CRUD、元数据持久化 |
| Logger | ✅ | 按日期滚动、保留7天 |
| ModelDownloader | ✅ | 断点续传、MD5 校验、镜像源 |
| bridge.dll 编译 | ✅ | VS2026 + CMake 成功编译 |
| PortAudio 集成 | ✅ | 设备枚举、音频流 start/stop |
| Ring Buffer | ✅ | SPSC 无锁、溢出保护 |
| 三轨混音器 | ✅ | 人声+伴奏+AI跟唱、软限幅 |
| 音频时钟 | ✅ | PortAudio 硬件时间戳 |
| PitchCorrector 骨架 | ✅ | 调式量化、移调、强度控制 |
| Python AI 脚本 | ✅ | Demucs/GPT-SoVITS/RVC 启动器 |

## 待本地完成

### 工程师 A（音频/C++）

1. **编译 aubio**
   ```bash
   cd electron/bridge/deps/aubio
   python waf configure build --prefix=../aubio-install
   ```
   或手动用 Visual Studio 编译 `src/` 下的源文件为静态库。

2. **编译 Rubber Band**
   ```bash
   cd electron/bridge/deps/rubberband
   meson setup build && ninja -C build
   ```

3. **启用 PitchCorrector 真实实现**
   - 取消注释 `pitch_corrector.cpp` 中的 aubio / Rubber Band 代码
   - 更新 `CMakeLists.txt` 中的库路径

4. **WASAPI 独占模式调优**
   - 在 `audio_engine.cpp` `Pa_OpenStream` 中使用 `PaWasapiStreamInfo` 开启独占模式
   - 实测 128 帧回调稳定性（xrun = 0）
   - 测量修音链路端到端延迟（目标 ≤50ms）

5. **延迟补偿调优**
   - 实测各模块延迟填入 `delayCompensationMs_`

### 工程师 B（AI/Python）

1. **PoC-3 显存验证**
   - RTX 3060 12GB 上同时加载 GPT-SoVITS + RVC
   - 确认分时加载 ≤15s

2. **AI 服务实际集成**
   - 将 `demucs_service.py` 接入 `AIProcessManager`
   - 启动 GPT-SoVITS `api_v2.py` 验证 HTTP 响应
   - 启动 RVC 实时推理

3. **PyInstaller 打包**
   ```bash
   pip install pyinstaller
   pyinstaller --onefile ai-services/demucs_service.py
   ```
   - 验证干净 Windows 机器运行

### 工程师 C（前端/全栈）

1. **本地启动 Electron**
   ```bash
   npm run dev
   ```
   - 验证所有页面路由
   - 验证设备枚举显示真实音频设备
   - 验证 IPC 双向通信

2. **连接真实数据**
   - VUMeter: 从 `audio:tick` 读取 RMS（Phase 2 完成后）
   - 歌词时间: 从 PortAudio 硬件时钟驱动（Phase 2 完成后）
   - 分离进度: 从 demucs stderr JSON 解析（Phase 3 完成后）

3. **UI 截图评审**
   - 首页、演唱页、设置页、向导页
   - 全屏歌词、Toast 通知

## 关键设计原则

1. **音频回调禁区**: PortAudio 回调内禁止任何 JS 逻辑、I/O、GC。仅做数据搬运。
2. **显存互斥**: GPT-SoVITS 和 RVC 不能同时占用 GPU。
3. **音频时钟驱动歌词**: 必须使用 PortAudio 硬件时间戳，绝不用 `Date.now()`。
4. **状态机约束**: 所有按钮检查前提条件，`error` 状态触发 Toast + 重试。

## 开发命令

```bash
# 前端开发
npm install
npm run dev

# TypeScript 检查
npx vue-tsc --noEmit

# 生产构建
npm run build
npm run build:win

# C++ DLL 编译（需 VS2022/2026）
cd electron/bridge
cmake -S . -B build -G "Visual Studio 18 2026" -A x64
cmake --build build --config Release

# 验证 DLL + portaudio.dll 复制到同级目录
Copy-Item build\deps\portaudio\Release\portaudio.dll build\bin\Release\portaudio.dll
```

## 里程碑

- **M1 (W2 末)** ✅: bridge.dll 编译通过，koffi 加载成功，设备枚举正常
- **M2 (W5 末)**: 音频管道完成，三轨混音稳定 2 小时，修音延迟 ≤50ms
- **M3 (W8 末)**: 代唱+跟唱全流程 Demo
- **M4 (W11 末)**: 安装包在干净 Windows 验证通过
