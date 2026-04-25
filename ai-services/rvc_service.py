#!/usr/bin/env python3
"""
Songger RVC 实时跟唱服务启动器
启动 RVC 实时推理服务

用法:
    python rvc_service.py --port 9873
"""

import sys
import os
import argparse
import subprocess

RVC_DIR = os.path.join(os.path.dirname(__file__), "RVC")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=9873)
    args = parser.parse_args()
    
    if not os.path.exists(RVC_DIR):
        print(f"[ERROR] RVC not found at {RVC_DIR}")
        print("[INFO] Please clone RVC-Project to ai-services/RVC/")
        sys.exit(1)
    
    print(f"[RVC] Starting real-time inference service on port {args.port}")
    
    # RVC 的实时推理入口（根据实际版本调整）
    # 常见入口：infer-web.py 或 api.py
    candidates = ["api.py", "infer-web.py", "gui_v1.py"]
    entry = None
    for c in candidates:
        p = os.path.join(RVC_DIR, c)
        if os.path.exists(p):
            entry = p
            break
    
    if not entry:
        print("[ERROR] No RVC entry script found")
        sys.exit(1)
    
    cmd = [sys.executable, entry, "--port", str(args.port)]
    proc = subprocess.Popen(cmd, cwd=RVC_DIR)
    proc.wait()

if __name__ == "__main__":
    main()
