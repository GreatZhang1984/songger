# Songger

AI-powered singing assistant for Windows. Real-time pitch correction, AI dubbing, and live streaming mix.

## 技术栈

- **UI**: Electron 34 + Vue 3 + Vite + TypeScript + Pinia
- **Audio**: PortAudio + aubio + Rubber Band Library (C++ bridge.dll)
- **AI**: Demucs + GPT-SoVITS + RVC
- **FFI**: koffi (Node.js ↔ C++)
- **Build**: electron-builder + CMake + VS2022

## 快速开始

### 环境要求

- Node.js 18+
- Python 3.10+（AI 服务开发）
- Visual Studio 2022 + C++ 桌面开发（bridge.dll 编译）
- CUDA 11.8+（GPU 推理，可选）

### 安装依赖

```bash
npm install
```

### 开发模式

```bash
npm run dev
```

### 编译 bridge.dll

```bash
cd electron/bridge
cmake -S . -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
```

### 构建安装包

```bash
npm run build:win
```

## 项目结构

```
songger/
├── electron/           # Electron 主进程 + 原生模块
│   ├── main.ts         # 主进程入口
│   ├── preload.ts      # 安全沙箱 preload
│   ├── core/           # StorageManager, ConfigManager
│   └── bridge/         # C++ bridge.dll (PortAudio + aubio + Rubber Band)
├── src/                # Vue 渲染进程
│   ├── views/          # 页面组件
│   ├── stores/         # Pinia 状态管理
│   ├── router/         # Vue Router
│   └── types/          # TypeScript 类型定义
├── package.json
├── vite.config.ts
└── .github/workflows/  # CI 配置
```

## 开发阶段

按开发计划执行：

- **P0 (Week 1-2)**: PoC 验证（音频延迟、AI 显存）
- **P1 (Week 2-3)**: 基础设施（本项目骨架）
- **P2 (Week 3-5)**: 核心音频管道（bridge.dll 完整实现）
- **P3-P7**: AI 模块、歌词、集成联调、打包

## License

MIT
