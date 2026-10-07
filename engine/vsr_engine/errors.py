class EngineError(Exception):
    """Lỗi có thông điệp hiển thị được cho người dùng."""


class MediaError(EngineError):
    pass


class DeviceUnavailable(EngineError):
    pass


class ModelMissing(EngineError):
    pass


class Cancelled(EngineError):
    pass
