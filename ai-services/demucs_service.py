#!/usr/bin/env python3
"""
Songger Demucs 人声分离服务
封装 Demucs 命令行，提供进度输出和取消功能

用法:
    python demucs_service.py <input_path> <output_dir>
"""

import sys
import subprocess
import json
import re
import signal
import os

def run_demucs(input_path: str, output_dir: str):
    """运行 Demucs 分离，输出 JSON 进度到 stderr"""
    cmd = [
        sys.executable, "-m", "demucs",
        "--two-stems=vocals",
        input_path,
        "--out", output_dir
    ]
    
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1
    )
    
    song_name = os.path.splitext(os.path.basename(input_path))[0]
    
    for line in proc.stdout:
        line = line.strip()
        # Demucs 输出进度格式示例：
        # "100%|██████████| 10/10 [00:05<00:00,  1.87it/s]"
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
    
    if proc.returncode == 0:
        # 输出文件路径
        no_vocals = os.path.join(output_dir, "htdemucs", song_name, "no_vocals.wav")
        vocals = os.path.join(output_dir, "htdemucs", song_name, "vocals.wav")
        print(json.dumps({
            "type": "done",
            "no_vocals": no_vocals,
            "vocals": vocals
        }), flush=True)
        return 0
    else:
        print(json.dumps({"type": "error", "message": f"Exit code {proc.returncode}"}), flush=True)
        return 1

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python demucs_service.py <input_path> <output_dir>", file=sys.stderr)
        sys.exit(1)
    
    input_path = sys.argv[1]
    output_dir = sys.argv[2]
    sys.exit(run_demucs(input_path, output_dir))
