import os
import platform

import psutil


def hardware_info() -> dict:
    vm = psutil.virtual_memory()
    return {
        "platform": platform.system().lower(),   # darwin | windows | linux
        "machine": platform.machine(),
        "os_version": platform.platform(),
        "cpu": platform.processor() or platform.machine(),
        "cpu_count": os.cpu_count() or 1,
        "total_ram": vm.total,
        "available_ram": vm.available,
    }
