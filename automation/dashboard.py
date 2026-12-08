"""Loopback dashboard and local game lifecycle."""

import json
import os
import mimetypes
import secrets
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import processes
from .recovery import Supervisor

# Direct Claude Code development: agent dispatch and recovery supervision are off unless explicitly enabled.
AGENTS_ENABLED = os.environ.get("CREASE_ENABLE_AGENTS") == "1"
from .state import BusyError, exclusive

GAME_PORT = 4173
GAME_URL = f"http://127.0.0.1:{GAME_PORT}/"


class Dashboard:
    def __init__(self, controller, port):
        self.controller = controller
        self.key = secrets.token_urlsafe(32)
        self.shutdown = threading.Event()
        self.hardware = None
        self.supervisor = Supervisor(controller)
        self.game = None
        self.game_build = None
        self.game_detail = "Verified game preview stopped" if controller.state.setting("verified_build") else "No verified build available"
        self.game_lock = threading.Lock()
        self.background = threading.Thread(target=self.work, daemon=True)
        self.watcher = threading.Thread(target=self.watch, daemon=True)
        self.server = ThreadingHTTPServer(("127.0.0.1", port), self.handler())
        self.address = f"http://127.0.0.1:{self.server.server_port}"

    def handler(self):
        dashboard = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def valid_request(self):
                return self.headers.get("Host") == f"127.0.0.1:{dashboard.server.server_port}"

            def response(self, status, value, content_type="application/json"):
                content = (json.dumps(value, ensure_ascii=False) if content_type == "application/json" else value)
                data = content.encode("utf-8") if isinstance(content, str) else content
                self.send_response(status)
                self.send_header("Content-Type", f"{content_type}; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Referrer-Policy", "no-referrer")
                self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; "
                                 "object-src 'none'; base-uri 'none'; form-action 'none'")
                self.end_headers()
                try:
                    self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def do_GET(self):
                if not self.valid_request():
                    self.response(403, {"error": "Loopback host required"})
                    return
                address = urlsplit(self.path)
                parameters = parse_qs(address.query)
                try:
                    if address.path in {"/", "/dashboard.js", "/dashboard.css"}:
                        self.asset(address.path)
                    elif address.path == "/api/status":
                        self.response(200, dashboard.snapshot())
                    elif address.path == "/api/prompt":
                        self.response(200, {"text": dashboard.controller.prompt(parameters["task"][0])})
                    elif address.path == "/api/log":
                        self.response(200, {"text": dashboard.controller.log(int(parameters["attempt"][0]))})
                    elif address.path == "/api/gate-log":
                        gates = dashboard.controller.state.rows("SELECT log FROM gates WHERE id=?", (parameters["gate"][0],))
                        if not gates or not gates[0]["log"]:
                            raise ValueError("No log saved for this gate")
                        self.response(200, {"text": dashboard.controller.saved_log(gates[0]["log"])})
                    elif address.path == "/api/game-log":
                        self.response(200, {"text": dashboard.controller.saved_log(dashboard.controller.runs / "game.log")})
                    else:
                        self.response(404, {"error": "Unknown route"})
                except (ValueError, KeyError, OSError) as error:
                    self.response(400, {"error": str(error)})

            def asset(self, path):
                name = "dashboard.html" if path == "/" else path[1:]
                data = (dashboard.controller.root / "automation" / name).read_text(encoding="utf-8")
                if path == "/":
                    data = data.replace("__CONTROL_KEY__", dashboard.key)
                self.response(200, data, mimetypes.guess_type(name)[0] or "text/plain")

            def do_POST(self):
                if (not self.valid_request() or self.headers.get("Origin") != dashboard.address
                    or not secrets.compare_digest(self.headers.get("X-Control-Key", ""), dashboard.key)):
                    self.response(403, {"error": "Local dashboard control key required"})
                    return
                try:
                    size = int(self.headers.get("Content-Length", "0"))
                    if not 0 < size <= 4096 or self.headers.get("Content-Type") != "application/json":
                        raise ValueError("Invalid action body")
                    body = json.loads(self.rfile.read(size))
                    if not isinstance(body, dict) or self.path != "/api/action":
                        raise ValueError("Invalid action")
                    self.response(200, dashboard.action(body))
                except (BusyError, ValueError, KeyError, OSError, RuntimeError) as error:
                    self.response(400, {"error": str(error)})

        return Handler

    def work(self):
        if not AGENTS_ENABLED:
            return
        try:
            with exclusive(self.controller.lock):
                self.controller.recover()
        except BusyError:
            pass
        next_hardware = 0
        while not self.shutdown.is_set():
            if time.monotonic() >= next_hardware:
                self.hardware = processes.hardware()
                next_hardware = time.monotonic() + 60
            if self.controller.state.mode() == "running":
                try:
                    self.integrate_ready()
                    self.controller.run(max_tasks=2)
                    self.integrate_ready()
                except BusyError:
                    pass
                except (OSError, RuntimeError, ValueError) as error:
                    self.controller.state.event(f"Worker stopped: {error}")
                    self.controller.state.control("paused", "automatic")
            self.shutdown.wait(2)

    def watch(self):
        """Heartbeat and recovery supervision run on their own thread, so a long agent run or Blender build in the
        worker thread never looks like a hung controller."""
        next_tick = 0
        while not self.shutdown.is_set():
            self.beat()
            if time.monotonic() >= next_tick:
                try:
                    if AGENTS_ENABLED:
                        self.supervisor.tick()
                except Exception as error:  # noqa: BLE001 - supervision must never stop the control room
                    self.controller.state.event(f"Supervisor error: {str(error)[:160]}")
                next_tick = time.monotonic() + 10
            self.shutdown.wait(5)

    def beat(self):
        """Liveness for the independent watchdog."""
        state = self.controller.state
        state.save_setting("controller_heartbeat", str(time.time()))
        state.save_setting("controller_pid", str(os.getpid()))
        state.save_setting("controller_identity", processes.process_identity(os.getpid()) or "")

    def integrate_ready(self):
        """Integrate verified candidates in order. Each one is re-verified on the current base before a fast-forward."""
        due = "SELECT id FROM tasks WHERE state='review' AND candidate IS NOT NULL AND retry_at<=? ORDER BY updated"
        for row in self.controller.state.rows(due, (time.time(),)):
            if self.controller.state.mode() != "running":
                return
            try:
                self.controller.integrate(row["id"])
            except BusyError:
                return
            except (OSError, RuntimeError, ValueError) as error:
                self.controller.state.event(f"{row['id']}: integration deferred · {str(error)[:160]}")
                return

    def start_game(self):
        with self.game_lock:
            saved = self.controller.state.setting("verified_build")
            build = Path(saved).resolve() if saved else None
            if not build or not build.is_relative_to(self.controller.runs.resolve()) or not (build / "index.html").is_file():
                self.game_detail = "Run Gate 1 to create a verified build"
                raise ValueError(self.game_detail)
            if self.game and self.game_build == build:
                return
            self.stop_game()
            logfile = self.controller.runs / "game.log"

            class StaticGame(SimpleHTTPRequestHandler):
                extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm"}

                def __init__(self, *args):
                    super().__init__(*args, directory=str(build))

                def log_message(self, format_string, *args):
                    with logfile.open("a", encoding="utf-8") as output:
                        output.write(f"{self.log_date_time_string()} {format_string % args}\n")

                def do_GET(self):
                    if self.headers.get("Host") != f"127.0.0.1:{GAME_PORT}":
                        self.send_error(403)
                    else:
                        super().do_GET()

                def do_HEAD(self):
                    if self.headers.get("Host") != f"127.0.0.1:{GAME_PORT}":
                        self.send_error(403)
                    else:
                        super().do_HEAD()

                def list_directory(self, _):
                    self.send_error(404)
                    return None

                def end_headers(self):
                    self.send_header("Cache-Control", "no-cache")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    super().end_headers()

            self.game = ThreadingHTTPServer(("127.0.0.1", GAME_PORT), StaticGame)
            self.game_build = build
            threading.Thread(target=self.game.serve_forever, daemon=True).start()
            self.game_detail = "Serving verified build"

    def stop_game(self):
        if self.game:
            self.game.shutdown()
            self.game.server_close()
            self.game = None
            self.game_build = None

    def game_status(self):
        with self.game_lock:
            latest = self.controller.state.setting("verified_build")
            return {"status": self.game_detail, "url": GAME_URL, "available": bool(latest),
                    "running": self.game is not None, "latest": latest == str(self.game_build)}

    def snapshot(self):
        return {**self.controller.snapshot(), "hardware": self.hardware, "game": self.game_status(),
                "assets": self.assets()}

    def assets(self):
        assets = []
        root = self.controller.root
        manifest = root / "assets" / "manifest.json"
        if manifest.is_file():
            assets.append({"name": manifest.relative_to(root).as_posix(), "size": manifest.stat().st_size})
            try:
                records = json.loads(manifest.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                records = []
            if isinstance(records, list):
                assets.extend({"name": record.get("path", record.get("asset_id")), "size": record.get("bytes"),
                               "status": record.get("status"), "license": record.get("license")}
                              for record in records if isinstance(record, dict))
        for relative in ("public/models", "public/wasm", "assets/optimized"):
            directory = root / relative
            if directory.is_dir():
                assets.extend({"name": path.relative_to(root).as_posix(), "size": path.stat().st_size}
                              for path in directory.iterdir() if path.is_file())
        return assets

    def action(self, body):
        action = body["action"]
        if action in {"pause", "resume", "stop"}:
            self.controller.state.control({"pause": "paused", "resume": "running", "stop": "stopped"}[action])
        elif action == "enqueue":
            self.controller.state.enqueue(body["task"])
        elif action == "stop-task":
            self.controller.state.hold(body["task"])
        elif action == "restart-task":
            self.controller.state.restart(body["task"])
        elif action == "integrate":
            self.controller.integrate(body["task"])
        elif action == "verify":
            if body["gate"] not in {"0", "1"}:
                raise ValueError("Only automated gates 0 and 1 can be checked here")
            self.dispatch(self.controller.verify_gate, body["gate"])
        elif action == "probe":
            self.dispatch(self.controller.probe)
        elif action == "game":
            self.start_game()
        else:
            raise ValueError("Unknown action")
        return {"accepted": True}

    def dispatch(self, function, *args):
        def run():
            try:
                function(*args)
            except (BusyError, OSError, RuntimeError, ValueError) as error:
                self.controller.state.event(str(error))
        threading.Thread(target=run, daemon=True).start()

    def serve(self, open_browser=False, start_game=False):
        self.background.start()
        self.watcher.start()
        print(f"Cricket control room: {self.address}", flush=True)
        if start_game:
            try:
                self.start_game()
            except (OSError, ValueError) as error:
                self.game_detail = str(error)
        if open_browser:
            webbrowser.open(self.address)
            if start_game and self.game:
                self.dispatch(self.open_game_when_ready)
        try:
            self.server.serve_forever(poll_interval=0.25)
        finally:
            if self.controller.state.mode() == "running":
                self.controller.state.control("paused")
            self.shutdown.set()
            self.server.server_close()
            self.background.join(timeout=5)
            with self.game_lock:
                self.stop_game()

    def open_game_when_ready(self):
        for _ in range(30):
            if self.game_status()["running"]:
                webbrowser.open(GAME_URL)
                return
            if self.shutdown.wait(0.5):
                return
