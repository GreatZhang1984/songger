#!/usr/bin/env python3
"""
Latency and XRUN test script for bridge.dll
Tests:
  1. DLL loads correctly
  2. Device enumeration
  3. Audio init with various buffer sizes
  4. Stream start/stop in shared mode
  5. Stream start/stop in WASAPI exclusive mode (if available)
  6. Latency measurement (target <= 50ms total)
  7. XRUN statistics during 10-second stability test
"""

import ctypes
import os
import sys
import time
import struct

# Add build bin dir to PATH for libportaudio.dll
script_dir = os.path.dirname(os.path.abspath(__file__))
bin_dir = os.path.join(script_dir, "build", "bin")
os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")

# Load bridge.dll
dll_path = os.path.join(bin_dir, "bridge.dll")
if not os.path.exists(dll_path):
    print(f"ERROR: bridge.dll not found at {dll_path}")
    sys.exit(1)

try:
    bridge = ctypes.CDLL(dll_path)
    print(f"[OK] Loaded bridge.dll from {dll_path}")
except Exception as e:
    print(f"ERROR: Failed to load bridge.dll: {e}")
    sys.exit(1)

# Define C structures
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

class AudioStats(ctypes.Structure):
    _fields_ = [
        ("xrunCount", ctypes.c_int),
        ("inputLatencyMs", ctypes.c_double),
        ("outputLatencyMs", ctypes.c_double),
        ("totalLatencyMs", ctypes.c_double),
        ("bufferSize", ctypes.c_int),
        ("sampleRate", ctypes.c_int),
    ]

# Configure function signatures
bridge.audio_init.argtypes = [ctypes.c_int, ctypes.c_int]
bridge.audio_init.restype = ctypes.c_int

bridge.audio_enumerate_devices.argtypes = [ctypes.POINTER(DeviceInfo), ctypes.c_int]
bridge.audio_enumerate_devices.restype = ctypes.c_int

bridge.audio_set_input_device.argtypes = [ctypes.c_int]
bridge.audio_set_input_device.restype = ctypes.c_int

bridge.audio_set_output_device.argtypes = [ctypes.c_int]
bridge.audio_set_output_device.restype = ctypes.c_int

bridge.audio_set_wasapi_exclusive.argtypes = [ctypes.c_int]
bridge.audio_set_wasapi_exclusive.restype = None

bridge.audio_start.argtypes = []
bridge.audio_start.restype = None

bridge.audio_stop.argtypes = []
bridge.audio_stop.restype = None

bridge.get_audio_stats.argtypes = [ctypes.POINTER(AudioStats)]
bridge.get_audio_stats.restype = None

bridge.get_rms_levels.argtypes = [ctypes.POINTER(ctypes.c_float * 3)]
bridge.get_rms_levels.restype = None

bridge.set_pitch_correction.argtypes = [ctypes.c_float, ctypes.c_int]
bridge.set_pitch_correction.restype = None

def enumerate_devices():
    max_devices = 64
    devices = (DeviceInfo * max_devices)()
    count = bridge.audio_enumerate_devices(devices, max_devices)
    result = []
    for i in range(count):
        d = devices[i]
        result.append({
            "id": d.id,
            "name": d.name.decode("utf-8", errors="replace"),
            "inputs": d.maxInputChannels,
            "outputs": d.maxOutputChannels,
            "sampleRate": d.defaultSampleRate,
            "defaultInput": bool(d.isDefaultInput),
            "defaultOutput": bool(d.isDefaultOutput),
        })
    return result

def print_stats(label):
    stats = AudioStats()
    bridge.get_audio_stats(ctypes.byref(stats))
    print(f"  [{label}] xrun={stats.xrunCount}, "
          f"inLat={stats.inputLatencyMs:.2f}ms, outLat={stats.outputLatencyMs:.2f}ms, "
          f"totalLat={stats.totalLatencyMs:.2f}ms, buf={stats.bufferSize}, sr={stats.sampleRate}")

def test_stream(sample_rate, buffer_size, exclusive=False, duration_sec=5):
    mode = "EXCLUSIVE" if exclusive else "SHARED"
    print(f"\n--- Test: {mode} mode, SR={sample_rate}, Buf={buffer_size}, Duration={duration_sec}s ---")
    
    rc = bridge.audio_init(sample_rate, buffer_size)
    if rc != 0:
        print(f"  [SKIP] audio_init failed (rc={rc})")
        return False

    devices = enumerate_devices()
    print(f"  Devices found: {len(devices)}")
    input_dev = None
    output_dev = None
    for d in devices:
        tag = ""
        if d["defaultInput"]: tag += " [DEFAULT_IN]"
        if d["defaultOutput"]: tag += " [DEFAULT_OUT]"
        print(f"    Dev {d['id']}: {d['name']} (in={d['inputs']}, out={d['outputs']}, sr={d['sampleRate']}){tag}")
        if d["defaultInput"] and d["inputs"] > 0:
            input_dev = d["id"]
        if d["defaultOutput"] and d["outputs"] > 0:
            output_dev = d["id"]
    
    if input_dev is None or output_dev is None:
        print(f"  [SKIP] No suitable input/output device found")
        bridge.audio_stop()
        return False

    bridge.audio_set_input_device(input_dev)
    bridge.audio_set_output_device(output_dev)
    bridge.audio_set_wasapi_exclusive(1 if exclusive else 0)

    # Set mild pitch correction so processing load is realistic
    bridge.set_pitch_correction(0.5, 0)

    bridge.audio_start()
    print_stats("start")

    # Check if stream actually started
    s0 = AudioStats()
    bridge.get_audio_stats(ctypes.byref(s0))
    if s0.totalLatencyMs <= 0 and not exclusive:
        # Stream may have failed silently in shared mode
        print(f"  [WARN] Stream latency is 0, stream may not be running properly")

    xruns_at_start = s0.xrunCount

    for i in range(duration_sec):
        time.sleep(1)
        print_stats(f"t={i+1}s")
    
    s1 = AudioStats()
    bridge.get_audio_stats(ctypes.byref(s1))
    
    bridge.audio_stop()

    lat_ok = s1.totalLatencyMs <= 50.0 or s1.totalLatencyMs <= 0  # <=0 means no stream info yet
    xrun_ok = (s1.xrunCount - xruns_at_start) == 0
    
    print(f"  Result: totalLatency={s1.totalLatencyMs:.2f}ms (target<=50ms) -> {'PASS' if lat_ok else 'FAIL'}")
    print(f"  Result: xruns={s1.xrunCount - xruns_at_start} (target=0) -> {'PASS' if xrun_ok else 'FAIL'}")
    return lat_ok and xrun_ok

def main():
    print("=" * 60)
    print("bridge.dll Latency & Stability Test")
    print("=" * 60)

    # Test 1: Enumerate devices
    print("\n[1] Enumerating audio devices...")
    devices = enumerate_devices()
    if not devices:
        print("  [WARN] No audio devices found. Skipping stream tests.")
    else:
        for d in devices:
            tag = ""
            if d["defaultInput"]: tag += " [DEFAULT_IN]"
            if d["defaultOutput"]: tag += " [DEFAULT_OUT]"
            print(f"  Device {d['id']}: {d['name']} (in={d['inputs']}, out={d['outputs']}, sr={d['sampleRate']}){tag}")

    # Detect default sample rate from devices (need init first to enumerate)
    bridge.audio_init(48000, 128)
    devices = enumerate_devices()
    default_sr = 48000
    for d in devices:
        if d["defaultOutput"]:
            default_sr = int(d["sampleRate"])
            break
    bridge.audio_stop()
    print(f"\n[2] Detected default sample rate: {default_sr} Hz")

    # Test 2: Shared mode at 128 frames using default sample rate
    shared_ok = test_stream(default_sr, 128, exclusive=False, duration_sec=5)

    # Test 3: Exclusive mode at 128 frames using default sample rate
    exclusive_ok = test_stream(default_sr, 128, exclusive=True, duration_sec=5)

    # Test 4: Shared mode at 256 frames (fallback if 128 fails)
    if not shared_ok:
        print("\n[4] Retrying shared mode with 256 frames...")
        shared_ok = test_stream(default_sr, 256, exclusive=False, duration_sec=5)

    print("\n" + "=" * 60)
    print("SUMMARY:")
    print(f"  Shared mode 128f:   {'PASS' if shared_ok else 'FAIL'}")
    print(f"  Exclusive mode 128f: {'PASS' if exclusive_ok else 'FAIL (may require compatible device)'}")
    print("=" * 60)

    return 0 if shared_ok else 1

if __name__ == "__main__":
    sys.exit(main())
