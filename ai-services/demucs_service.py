#!/usr/bin/env python3
"""
Songger Demucs 人声分离服务
封装 Demucs 命令行，提供进度输出和取消功能。
通过 monkey-patch torchaudio.save 使用 soundfile，绕过 torchcodec 依赖。

用法:
    python demucs_service.py <input_path> <output_dir>
"""

import sys
import subprocess
import json
import re
import os
import tempfile

# Wrapper 脚本：在调用 demucs 前将 torchaudio.save 替换为 soundfile 实现，
# 避免 torchaudio 2.11+ 默认依赖 torchcodec + FFmpeg 的问题。
_WRAPPER = '''
import sys
import torchaudio
import torch

try:
    import soundfile as sf
except ImportError:
    sf = None

def _patched_save(filepath, src, sample_rate, **kwargs):
    if sf is None:
        raise RuntimeError("soundfile is not installed. Run: pip install soundfile")
    import numpy as np
    # src shape: (channels, samples) -> (samples, channels)
    data = src.detach().cpu().numpy().T
    subtype = None
    bits = kwargs.get("bits_per_sample")
    enc = kwargs.get("encoding")
    if bits == 16:
        subtype = "PCM_16"
    elif bits == 24:
        subtype = "PCM_24"
    elif bits == 32:
        subtype = "FLOAT" if enc == "PCM_F" else "PCM_32"
    else:
        subtype = "PCM_16"
    sf.write(filepath, data, sample_rate, subtype=subtype)

torchaudio.save = _patched_save

from demucs.separate import main
main(sys.argv[1:])
'''


def run_demucs(input_path: str, output_dir: str):
    """运行 Demucs 分离，输出 JSON 进度到 stdout"""
    song_name = os.path.splitext(os.path.basename(input_path))[0]

    # 创建临时 wrapper 脚本
    with tempfile.NamedTemporaryFile(mode="w", suffix=".py", delete=False, encoding="utf-8") as f:
        f.write(_WRAPPER)
        wrapper_path = f.name

    # Demucs 在 Windows 上中文目录名会乱码，用临时目录输出，再复制到目标目录
    with tempfile.TemporaryDirectory() as tmp_out:
        try:
            cmd = [
                sys.executable, wrapper_path,
                input_path,
                "--two-stems=vocals",
                "--out", tmp_out
            ]

            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1
            )

            for line in proc.stdout:
                line = line.strip()
                match = re.search(r'(\d+)%', line)
                if match:
                    progress = int(match.group(1))
                    print(json.dumps({
                        "type": "progress",
                        "progress": progress,
                        "song": song_name
                    }), flush=True)
                else:
                    print(json.dumps({"type": "log", "message": line}), flush=True)

            proc.wait()

            if proc.returncode != 0:
                print(json.dumps({
                    "type": "error",
                    "message": f"Demucs 进程退出码 {proc.returncode}"
                }), flush=True)
                return 1

            # Demucs 输出在 tmp_out/htdemucs/<song_name>/ 下
            # 遍历 htdemucs 子目录以处理可能的编码问题
            htdemucs_dir = os.path.join(tmp_out, "htdemucs")
            if not os.path.isdir(htdemucs_dir):
                print(json.dumps({
                    "type": "error",
                    "message": "Demucs 输出目录未找到"
                }), flush=True)
                return 1

            # 找到 demucs 创建的子目录（歌曲名目录）
            subdirs = [d for d in os.listdir(htdemucs_dir) if os.path.isdir(os.path.join(htdemucs_dir, d))]
            if not subdirs:
                print(json.dumps({
                    "type": "error",
                    "message": "Demucs 输出子目录未找到"
                }), flush=True)
                return 1

            src_dir = os.path.join(htdemucs_dir, subdirs[0])
            src_no_vocals = os.path.join(src_dir, "no_vocals.wav")
            src_vocals = os.path.join(src_dir, "vocals.wav")

            if not os.path.exists(src_no_vocals) or not os.path.exists(src_vocals):
                print(json.dumps({
                    "type": "error",
                    "message": f"输出文件未找到: {src_no_vocals} / {src_vocals}"
                }), flush=True)
                return 1

            # 确保目标目录存在
            os.makedirs(output_dir, exist_ok=True)

            # 复制到目标目录的固定英文文件名
            dst_no_vocals = os.path.join(output_dir, "no_vocals.wav")
            dst_vocals = os.path.join(output_dir, "vocals.wav")
            import shutil
            shutil.copy2(src_no_vocals, dst_no_vocals)
            shutil.copy2(src_vocals, dst_vocals)

            print(json.dumps({
                "type": "done",
                "no_vocals": dst_no_vocals,
                "vocals": dst_vocals
            }), flush=True)
            return 0

        except FileNotFoundError as e:
            print(json.dumps({
                "type": "error",
                "message": f"找不到命令: {e}. 请确保 demucs 已安装 (pip install demucs)"
            }), flush=True)
            return 1
        except Exception as e:
            print(json.dumps({
                "type": "error",
                "message": str(e)
            }), flush=True)
            return 1
        finally:
            try:
                os.unlink(wrapper_path)
            except OSError:
                pass


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({
            "type": "error",
            "message": "Usage: python demucs_service.py <input_path> <output_dir>"
        }), flush=True)
        sys.exit(1)

    input_path = sys.argv[1]
    output_dir = sys.argv[2]
    sys.exit(run_demucs(input_path, output_dir))
