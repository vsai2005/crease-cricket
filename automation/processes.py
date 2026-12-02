"""Bounded subprocesses and local hardware observations."""

import ctypes
import os
import platform
import signal
import subprocess
import time
from pathlib import Path

from . import adapters


if os.name == "nt":
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.GetProcessTimes.argtypes = [wintypes.HANDLE, *([ctypes.POINTER(wintypes.FILETIME)] * 4)]
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]

    class BasicLimits(ctypes.Structure):
        _fields_ = [
            ("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64),
            ("flags", wintypes.DWORD), ("min_memory", ctypes.c_size_t), ("max_memory", ctypes.c_size_t),
            ("max_processes", wintypes.DWORD), ("affinity", ctypes.c_size_t),
            ("priority", wintypes.DWORD), ("scheduling", wintypes.DWORD),
        ]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [
            ("basic", BasicLimits), ("io", ctypes.c_uint64 * 6),
            ("process_memory", ctypes.c_size_t), ("job_memory", ctypes.c_size_t),
            ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t),
        ]

    class MemoryStatus(ctypes.Structure):
        _fields_ = [("length", wintypes.DWORD), ("load", wintypes.DWORD)] + [
            (name, ctypes.c_uint64)
            for name in ("total", "available", "page_total", "page_available",
                         "virtual_total", "virtual_available", "extended")
        ]


def process_identity(pid):
    if not pid:
        return None
    if os.name == "nt":
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return None
        times = [wintypes.FILETIME() for _ in range(4)]
        try:
            if kernel.GetProcessTimes(handle, *(ctypes.byref(value) for value in times)):
                return f"{times[0].dwHighDateTime}:{times[0].dwLowDateTime}"
        finally:
            kernel.CloseHandle(handle)
        return None
    try:
        if Path("/proc").is_dir():
            return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]
        code, result = adapters.probe_output("ps", "-p", str(pid), "-o", "lstart=")
        return result.strip() if not code else None
    except (OSError, IndexError):
        return None


def terminate_group(pid):
    if os.name == "nt":
        adapters.probe_output("taskkill", "/PID", str(pid), "/T", "/F")
        return
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


class ManagedProcess:
    def __init__(self, argv, cwd, logfile, *, stdin=None, extra_env=None):
        self.job = None
        self.input = None
        self.started = time.monotonic()
        self.output = logfile.open("ab")
        self.environment = adapters.environment()
        if extra_env:
            self.environment.update(extra_env)
        options = dict(cwd=cwd, stdin=subprocess.DEVNULL, stdout=self.output, stderr=subprocess.STDOUT,
                       env=self.environment)
        if stdin is not None:
            import tempfile
            self.input = tempfile.TemporaryFile()
            self.input.write(stdin.encode("utf-8"))
            self.input.seek(0)
            options["stdin"] = self.input
        try:
            if os.name == "nt":
                self.job = kernel.CreateJobObjectW(None, None)
                limit = ExtendedLimits()
                limit.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                if not self.job or not kernel.SetInformationJobObject(
                    self.job, 9, ctypes.byref(limit), ctypes.sizeof(limit)
                ):
                    raise OSError("Could not configure Windows child process job")
                self.process = subprocess.Popen(argv, **options, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
                if not kernel.AssignProcessToJobObject(self.job, int(self.process._handle)):
                    terminate_group(self.process.pid)
                    self.process.wait(timeout=5)
                    raise OSError("Could not contain the Windows child process tree")
            else:
                self.process = subprocess.Popen(argv, **options, start_new_session=True)
        except BaseException:
            self.close()
            raise

    @property
    def pid(self):
        return self.process.pid

    def close(self):
        if self.job:
            kernel.CloseHandle(self.job)
            self.job = None
        elif os.name != "nt" and hasattr(self, "process"):
            terminate_group(self.process.pid)
        if hasattr(self, "process") and self.process.poll() is None:
            self.process.wait(timeout=5)
        if self.input:
            self.input.close()
        self.output.close()

    def wait(self, timeout, cancelled):
        while self.process.poll() is None:
            reason = cancelled()
            if reason:
                return None, reason
            if time.monotonic() - self.started > timeout:
                return None, "Timed out"
            time.sleep(0.2)
        return self.process.returncode, None

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


def memory_status():
    if os.name == "nt":
        info = MemoryStatus()
        info.length = ctypes.sizeof(info)
        if kernel.GlobalMemoryStatusEx(ctypes.byref(info)):
            return {"total": info.total, "available": info.available}
    elif Path("/proc/meminfo").is_file():
        rows = Path("/proc/meminfo").read_text().splitlines()
        stats = dict(line.split(":", 1) for line in rows)
        return {key: int(stats[field].split()[0]) * 1024
                for key, field in (("total", "MemTotal"), ("available", "MemAvailable")) if field in stats}
    else:
        code, result = adapters.probe_output("sysctl", "-n", "hw.memsize")
        if not code and result.strip().isdigit():
            return {"total": int(result.strip()), "available": None}
    return None


def worker_limit(memory):
    available = (memory or {}).get("available") or 0
    return 2 if available >= 3 * (1024 ** 3) and (os.cpu_count() or 0) >= 4 else 1


def hardware():
    memory = memory_status()
    cpu = platform.processor() or platform.machine()
    gpu = {"adapter": None, "utilization_percent": None, "memory_mib": None, "sensor": None}
    if os.name == "nt":
        ps = adapters.executable("powershell")
        if ps:
            code, result = adapters.probe_output(
                ps, "-NoProfile", "-NonInteractive", "-Command",
                "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name",
            )
            if not code:
                gpu["adapter"] = ", ".join(result.splitlines()).strip() or None
    nvidia = adapters.executable("nvidia-smi")
    if nvidia:
        code, result = adapters.probe_output(
            nvidia, "--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits",
        )
        if not code and result.splitlines():
            fields = [item.strip() for item in result.splitlines()[0].split(",")]
            if len(fields) == 4:
                name, load, used, total = fields
                gpu = {"adapter": name, "utilization_percent": int(load) if load.isdigit() else None,
                       "memory_mib": {"used": int(used), "total": int(total)} if used.isdigit() and total.isdigit() else None,
                       "sensor": "nvidia-smi"}
    return {"cpu": cpu, "logical_cores": os.cpu_count(), "memory_bytes": memory,
            "gpu": gpu, "gpu_workloads": "none scheduled", "worker_limit": worker_limit(memory), "sampled": time.time()}
