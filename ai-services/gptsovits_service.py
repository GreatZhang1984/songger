#!/usr/bin/env python3
"""
Songger GPT-SoVITS 代唱服务启动器
启动 GPT-SoVITS API 服务（api_v2.py），包装为标准进程

用法:
    python gptsovits_service.py --port 9872
"""

import sys
import os
import argparse

# 将 GPT-SoVITS 目录加入路径
GPT_SOVITS_DIR = os.path.join(os.path.dirname(__file__), "GPT-SoVITS")
if os.path.exists(GPT_SOVITS_DIR):
    sys.path.insert(0, GPT_SOVITS_DIR)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=9872)
    args = parser.parse_args()
    
    # 检查 GPT-SoVITS 是否存在
    api_path = os.path.join(GPT_SOVITS_DIR, "api_v2.py")
    if not os.path.exists(api_path):
        print(f"[ERROR] GPT-SoVITS not found at {GPT_SOVITS_DIR}")
        print("[INFO] Please clone GPT-SoVITS to ai-services/GPT-SoVITS/")
        sys.exit(1)
    
    print(f"[GPT-SoVITS] Starting API service on port {args.port}")
    
    # 启动 API 服务
    import subprocess
    cmd = [sys.executable, api_path, "--port", str(args.port)]
    proc = subprocess.Popen(cmd, cwd=GPT_SOVITS_DIR)
    proc.wait()

if __name__ == "__main__":
    main()
