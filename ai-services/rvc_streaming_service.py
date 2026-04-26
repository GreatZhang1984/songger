#!/usr/bin/env python3
"""
Songger RVC 实时流式推理服务 (TCP 版)
通过 localhost TCP 与 bridge.dll 双向传输 float32 PCM 音频。

协议：
  1. C++ 连接 input  port 9999 (发送原始音频到 Python)
  2. C++ 发送 12 字节 header: int32 sampleRate, int32 channels, int32 blockFrames
  3. C++ 连接 output port 9998 (接收处理后的音频)
  4. 之后双向持续传输 blockFrames * channels * 4 字节的 float32 数据包

当前为 MVP 阶段：透传/回声模式（验证管道），后续接入 RVC 推理。

用法：
    python rvc_streaming_service.py
"""

import sys
import socket
import struct
import time
import numpy as np

INPUT_PORT = 9999
OUTPUT_PORT = 9998


def create_server(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", port))
    s.listen(1)
    return s


def read_exact(conn, n):
    """阻塞读取恰好 n 字节"""
    buf = b""
    while len(buf) < n:
        chunk = conn.recv(n - len(buf))
        if not chunk:
            return None
        buf += chunk
    return buf


def handle_session(input_conn, output_conn, block_frames, channels):
    """处理一个完整的音频会话"""
    packet_bytes = block_frames * channels * 4  # float32
    packet_count = 0
    try:
        while True:
            data = read_exact(input_conn, packet_bytes)
            if data is None:
                print("[RVC-Streaming] Input disconnected", flush=True)
                break

            audio = np.frombuffer(data, dtype=np.float32).copy()

            # === MVP: 透传/回声模式 ===
            # TODO: 在此处接入 RVC 实时推理
            processed = audio

            output_conn.sendall(processed.tobytes())

            packet_count += 1
            if packet_count % 1000 == 0:
                print(f"[RVC-Streaming] Relayed {packet_count} packets", flush=True)

    except ConnectionResetError:
        print("[RVC-Streaming] Connection reset by peer", flush=True)
    except BrokenPipeError:
        print("[RVC-Streaming] Broken pipe", flush=True)


def main():
    print("[RVC-Streaming] Starting TCP audio relay service", flush=True)
    print(f"[RVC-Streaming] Input server  : 127.0.0.1:{INPUT_PORT}", flush=True)
    print(f"[RVC-Streaming] Output server : 127.0.0.1:{OUTPUT_PORT}", flush=True)

    input_server = create_server(INPUT_PORT)
    output_server = create_server(OUTPUT_PORT)

    print("[RVC-Streaming] Waiting for C++ bridge connections...", flush=True)

    while True:
        # 1. Accept input connection
        input_conn, input_addr = input_server.accept()
        print(f"[RVC-Streaming] Input connected from {input_addr}", flush=True)

        # 2. Read header
        header = read_exact(input_conn, 12)
        if header is None:
            print("[RVC-Streaming] Input disconnected before header, waiting for next client...", flush=True)
            input_conn.close()
            continue

        sample_rate, channels, block_frames = struct.unpack("<iii", header)
        print(f"[RVC-Streaming] Header: sampleRate={sample_rate}, channels={channels}, blockFrames={block_frames}", flush=True)

        # 3. Accept output connection
        output_conn, output_addr = output_server.accept()
        print(f"[RVC-Streaming] Output connected from {output_addr}", flush=True)

        print(f"[RVC-Streaming] Packet size: {block_frames * channels * 4} bytes", flush=True)
        print("[RVC-Streaming] Pipeline active — echoing audio (MVP mode)", flush=True)

        handle_session(input_conn, output_conn, block_frames, channels)

        input_conn.close()
        output_conn.close()
        print("[RVC-Streaming] Session closed, waiting for next client...", flush=True)

    input_server.close()
    output_server.close()
    print("[RVC-Streaming] Shutdown complete", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
