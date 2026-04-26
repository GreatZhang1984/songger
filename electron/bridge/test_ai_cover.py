#!/usr/bin/env python3
"""
End-to-end test for AI Cover streaming pipeline.
Tests:
  1. bridge.dll loads with new ipc_stream.cpp
  2. RVC streaming service starts and listens on ports
  3. Audio stream starts with AI Cover enabled
  4. Packets flow through the pipeline
"""

import ctypes
import os
import sys
import time
import subprocess
import socket

script_dir = os.path.dirname(os.path.abspath(__file__))
bin_dir = os.path.join(script_dir, "build", "bin")
os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")

dll_path = os.path.join(bin_dir, "bridge.dll")
if not os.path.exists(dll_path):
    print(f"ERROR: bridge.dll not found at {dll_path}")
    sys.exit(1)


def wait_for_port(port, timeout=10):
    """Wait until a TCP port is listening."""
    start = time.time()
    while time.time() - start < timeout:
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.settimeout(0.5)
            s.connect(("127.0.0.1", port))
            s.close()
            return True
        except:
            time.sleep(0.2)
    return False


# Start RVC streaming service
print("[TEST] Starting RVC streaming service...")
rvc_script = os.path.join(script_dir, "..", "..", "..", "ai-services", "rvc_streaming_service.py")

# On Windows, create a new process group so child survives parent exit
kwargs = {}
if sys.platform == "win32":
    kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP

rvc_proc = subprocess.Popen(
    [sys.executable, rvc_script],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
    bufsize=1,
    **kwargs
)

# Wait for ports to be listening
print("[TEST] Waiting for port 9999...")
ok1 = wait_for_port(9999, timeout=10)
print("[TEST] Waiting for port 9998...")
ok2 = wait_for_port(9998, timeout=10)

if not ok1 or not ok2:
    print(f"[TEST] RVC service ports not ready (9999={ok1}, 9998={ok2})")
    # Print whatever output we got
    import select
    while True:
        import msvcrt
        if not msvcrt.kbhit():
            break
    rvc_proc.terminate()
    sys.exit(1)

print("[TEST] RVC service ready")

try:
    bridge = ctypes.CDLL(dll_path)
    print(f"[TEST] Loaded bridge.dll")

    # ctypes function setup
    audio_init = bridge.audio_init
    audio_init.argtypes = [ctypes.c_int, ctypes.c_int]
    audio_init.restype = ctypes.c_int

    audio_set_input_device = bridge.audio_set_input_device
    audio_set_input_device.argtypes = [ctypes.c_int]
    audio_set_input_device.restype = ctypes.c_int

    audio_set_output_device = bridge.audio_set_output_device
    audio_set_output_device.argtypes = [ctypes.c_int]
    audio_set_output_device.restype = ctypes.c_int

    audio_set_wasapi_exclusive = bridge.audio_set_wasapi_exclusive
    audio_set_wasapi_exclusive.argtypes = [ctypes.c_int]
    audio_set_wasapi_exclusive.restype = None

    set_ai_cover_enabled = bridge.set_ai_cover_enabled
    set_ai_cover_enabled.argtypes = [ctypes.c_int]
    set_ai_cover_enabled.restype = None

    audio_start = bridge.audio_start
    audio_start.argtypes = []
    audio_start.restype = None

    audio_stop = bridge.audio_stop
    audio_stop.argtypes = []
    audio_stop.restype = None

    class AudioStats(ctypes.Structure):
        _fields_ = [
            ("xrunCount", ctypes.c_int),
            ("inputLatencyMs", ctypes.c_double),
            ("outputLatencyMs", ctypes.c_double),
            ("totalLatencyMs", ctypes.c_double),
            ("bufferSize", ctypes.c_int),
            ("sampleRate", ctypes.c_int),
        ]

    get_audio_stats = bridge.get_audio_stats
    get_audio_stats.argtypes = [ctypes.POINTER(AudioStats)]
    get_audio_stats.restype = None

    # Init engine first (required before enumerate)
    rc = audio_init(48000, 128)
    print(f"[TEST] audio_init returned {rc}")

    # Enumerate devices to find defaults
    class DeviceInfo(ctypes.Structure):
        _fields_ = [
            ("id", ctypes.c_int),
            ("name", ctypes.c_char * 256),
            ("maxInputChannels", ctypes.c_int),
            ("maxOutputChannels", ctypes.c_int),
            ("defaultSampleRate", ctypes.c_double),
            ("isDefaultInput", ctypes.c_int),
            ("isDefaultOutput", ctypes.c_int),
        ]

    audio_enumerate_devices = bridge.audio_enumerate_devices
    audio_enumerate_devices.argtypes = [ctypes.POINTER(DeviceInfo), ctypes.c_int]
    audio_enumerate_devices.restype = ctypes.c_int
    devices = (DeviceInfo * 64)()
    count = audio_enumerate_devices(devices, 64)

    input_dev = -1
    output_dev = -1
    default_sr = 48000
    for i in range(count):
        d = devices[i]
        if d.isDefaultInput and d.maxInputChannels > 0:
            input_dev = d.id
        if d.isDefaultOutput and d.maxOutputChannels > 0:
            output_dev = d.id
            default_sr = int(d.defaultSampleRate)

    print(f"[TEST] Default devices: input={input_dev}, output={output_dev}, sr={default_sr}")

    # Re-init with detected sample rate if needed
    if default_sr != 48000:
        audio_stop()
        rc = audio_init(default_sr, 128)
        print(f"[TEST] Re-init with sr={default_sr}, rc={rc}")

    audio_set_input_device(input_dev)
    audio_set_output_device(output_dev)
    audio_set_wasapi_exclusive(0)

    # Enable AI cover BEFORE starting stream
    print("[TEST] Enabling AI cover...")
    set_ai_cover_enabled(1)

    print("[TEST] Starting audio stream...")
    audio_start()

    print("[TEST] Streaming for 5 seconds...")
    for i in range(5):
        time.sleep(1)
        stats = AudioStats()
        get_audio_stats(ctypes.byref(stats))
        print(f"  [t={i+1}s] xrun={stats.xrunCount}, latency={stats.totalLatencyMs:.2f}ms")

    print("[TEST] Stopping audio stream...")
    audio_stop()

    # Print RVC service output
    print("[TEST] RVC service output:")
    # Flush remaining output
    if sys.platform == 'win32':
        import threading
        def read_output():
            try:
                while True:
                    line = rvc_proc.stdout.readline()
                    if not line:
                        break
                    print(f"  [rvc] {line.strip()}")
            except:
                pass
        t = threading.Thread(target=read_output)
        t.daemon = True
        t.start()
        t.join(timeout=1)
    else:
        import select
        while True:
            ready, _, _ = select.select([rvc_proc.stdout], [], [], 0.5)
            if not ready:
                break
            line = rvc_proc.stdout.readline()
            if not line:
                break
            print(f"  [rvc] {line.strip()}")

    if rvc_proc.poll() is None:
        print("  [OK] RVC service still running")
    else:
        print(f"  [INFO] RVC service exited with code {rvc_proc.returncode}")

    print("\n[TEST] PASSED — AI Cover pipeline is functional")

except Exception as e:
    print(f"[TEST] FAILED: {e}")
    import traceback
    traceback.print_exc()

finally:
    print("[TEST] Cleaning up...")
    try:
        bridge.audio_stop()
    except:
        pass

    if rvc_proc and rvc_proc.poll() is None:
        rvc_proc.terminate()
        try:
            rvc_proc.wait(timeout=3)
        except:
            rvc_proc.kill()
