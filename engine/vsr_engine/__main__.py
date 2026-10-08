import argparse
import json
import os
import secrets
import socket
import sys


def _cmd_remove(args) -> int:
    from vsr_engine.config import Settings
    from vsr_engine.device import select_device
    from vsr_engine.errors import EngineError
    from vsr_engine.inpaint.registry import InpainterPool
    from vsr_engine.pipeline import run_removal
    from vsr_engine.project import Region, RemoveSpec

    try:
        settings = Settings.load(device=args.device)
        regions = [
            Region(id=f"r{i}", kind=args.kind, bbox=tuple(int(v) for v in b.split(",")))
            for i, b in enumerate(args.bbox)
        ]
        spec = RemoveSpec(source=args.input, output=args.output, algorithm=args.algorithm, regions=regions)
        pool = InpainterPool(settings, select_device(settings.device))

        def progress(done: int, total: int) -> None:
            print(f"\r{done}/{total} frames", end="", file=sys.stderr, flush=True)

        run_removal(spec, settings, pool, on_progress=progress)
        print(f"\nXong: {args.output}", file=sys.stderr)
        return 0
    except (EngineError, ValueError) as e:
        print(f"\nLỗi: {e}", file=sys.stderr)
        return 1


def _cmd_serve(args) -> int:
    import uvicorn

    from vsr_engine.api.app import create_app
    from vsr_engine.config import Settings
    from vsr_engine.device import select_device

    token = os.environ.get("VSR_TOKEN") or secrets.token_urlsafe(24)
    settings = Settings.load(device=args.device)
    app = create_app(settings, token, select_device(settings.device))

    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", args.port))
    sock.listen(128)  # listen trước khi báo ready: client kết nối ngay sẽ chờ trong backlog thay vì bị từ chối
    print(json.dumps({"event": "ready", "port": sock.getsockname()[1]}), flush=True)

    parent = os.environ.get("VSR_PARENT_PID")
    if parent and parent.isdigit():
        from vsr_engine.watchdog import start_watchdog

        start_watchdog(int(parent), lambda: os._exit(0))

    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    server.run(sockets=[sock])
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="vsr_engine")
    sub = p.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("remove", help="Xoá subtitle/logo khỏi một video")
    r.add_argument("-i", "--input", required=True)
    r.add_argument("-o", "--output", required=True)
    r.add_argument("--bbox", action="append", required=True, help="x,y,w,h (lặp lại cho nhiều vùng)")
    r.add_argument("--kind", default="subtitle", choices=["subtitle", "static_logo"])
    r.add_argument("--algorithm", default="sttn", choices=["sttn", "lama", "propainter", "opencv"])
    r.add_argument("--device", default="auto")
    r.set_defaults(func=_cmd_remove)

    s = sub.add_parser("serve", help="Chạy HTTP API local (cho app desktop)")
    s.add_argument("--port", type=int, default=0)
    s.add_argument("--device", default="auto")
    s.set_defaults(func=_cmd_serve)

    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
