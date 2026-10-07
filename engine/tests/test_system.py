from vsr_engine.system import hardware_info


def test_hardware_info():
    hw = hardware_info()
    assert hw["platform"] and hw["machine"]
    assert hw["total_ram"] > 0
    assert hw["cpu_count"] >= 1
