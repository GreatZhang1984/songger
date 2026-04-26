#!/usr/bin/env python3
"""
通用音频格式转换服务
支持将各种音频格式（包括加密的 KGG）转换为标准 WAV。

用法:
    python audio_converter.py <input_path> <output_dir>
    输出 JSON: {"success": true/false, "output": "path/to/output.wav", "error": "..."}
"""

import sys
import os
import subprocess
import json
import shutil


def find_ffmpeg():
    """查找系统上的 ffmpeg 可执行文件"""
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        return ffmpeg
    # 常见 Windows 路径
    candidates = [
        r"C:\ffmpeg\bin\ffmpeg.exe",
        r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


def convert_with_ffmpeg(ffmpeg_path, input_path, output_path):
    """使用 ffmpeg 转换音频为 WAV"""
    cmd = [
        ffmpeg_path,
        '-y',
        '-hide_banner',
        '-loglevel', 'error',
        '-i', input_path,
        '-ar', '44100',
        '-ac', '2',
        '-sample_fmt', 's16',
        output_path
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    return result.returncode == 0, result.stderr


def try_kgg_decrypt(input_path, output_path):
    """
    尝试解密 KGG / KGMA 格式。
    KGG 和 KGMA 是酷狗音乐的加密格式，ffmpeg 通常无法直接解码。
    此处提供一个可扩展的框架；用户可自行接入解密工具。
    """
    # TODO: 接入 KGG/KGMA 解密逻辑
    # 已知方案（需用户自行准备解密工具/密钥）：
    # 1. 使用 unlock-music 的 KGG/KGMA 解密模块
    # 2. 使用 kgmdump 等第三方工具
    # 3. 从酷狗客户端提取密钥后自行解密
    ext = os.path.splitext(input_path)[1].lower()
    return False, f"{ext.upper()} 是酷狗音乐加密格式，当前版本暂不支持自动解密。请先使用第三方工具转换为 MP3/WAV 后导入。"


def convert_audio(input_path, output_dir):
    """主转换函数"""
    ext = os.path.splitext(input_path)[1].lower()
    base_name = os.path.splitext(os.path.basename(input_path))[0]
    output_path = os.path.join(output_dir, base_name + '.wav')

    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        return {"success": False, "output": None, "error": "未找到 ffmpeg，请安装 ffmpeg 并加入 PATH"}

    # 标准格式直接转码
    if ext in ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.wma', '.ape']:
        ok, err = convert_with_ffmpeg(ffmpeg, input_path, output_path)
        if ok:
            return {"success": True, "output": output_path, "error": None}
        return {"success": False, "output": None, "error": f"ffmpeg 转换失败: {err}"}

    # KGG / KGMA 格式：先尝试 ffmpeg（某些未加密的版本可能可行）
    if ext in ['.kgg', '.kgma']:
        ok, err = convert_with_ffmpeg(ffmpeg, input_path, output_path)
        if ok:
            return {"success": True, "output": output_path, "error": None}

        # ffmpeg 失败，尝试专用解密
        ok2, err2 = try_kgg_decrypt(input_path, output_path)
        if ok2:
            return {"success": True, "output": output_path, "error": None}
        return {"success": False, "output": None, "error": err2}

    # 未知格式：尝试 ffmpeg
    ok, err = convert_with_ffmpeg(ffmpeg, input_path, output_path)
    if ok:
        return {"success": True, "output": output_path, "error": None}
    return {"success": False, "output": None, "error": f"不支持的格式 {ext}: {err}"}


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"success": False, "error": "Usage: python audio_converter.py <input> <output_dir>"}))
        sys.exit(1)

    input_path = sys.argv[1]
    output_dir = sys.argv[2]

    result = convert_audio(input_path, output_dir)
    print(json.dumps(result))
    sys.exit(0 if result["success"] else 1)
