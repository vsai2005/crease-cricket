"""Loopback dashboard and local game lifecycle."""

import json
import mimetypes
import secrets
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from . import adapters, processes
from .state import BusyError

GAME_PORT = 4173
GAME_URL = f"http://127.0.0.1:{GAME_PORT}/"


class Dashboard:
    def __init__(self, controller, port):
        self.controller = controller
        self.key = secrets.token_urlsafe(32)
        self.shutdown = threading.Event()
        self.hardware = None
        self.game = None
        self.game_detail = "Stopped"
        self.game_lock = threading.Lock()
        self.background = threading.Thread(target=self.work, daemon=True)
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
        next_hardware = 0
        while not self.shutdown.is_set():
            if time.monotonic() >= next_hardware:
                self.hardware = processes.hardware()
                next_hardware = time.monotonic() + 60
            if self.controller.state.mode() == "running":
                try:
                    self.controller.run()
                except BusyError:
                    pass
                except (OSError, RuntimeError, ValueError) as error:
                    self.controller.state.event(f"Worker stopped: {error}")
                    self.controller.state.control("paused")
            self.shutdown.wait(2)

    def start_game(self):
        with self.game_lock:
            if self.game and self.game.process.poll() is None:
                return
            vite = self.controller.root / "node_modules" / "vite" / "bin" / "vite.js"
            node = adapters.executable("node")
            if not vite.is_file() or not node:
                raise ValueError("Node or Vite is missing. Install the project dependencies before launching.")
            logfile = self.controller.runs / "game.log"
            production = (self.controller.root / "dist" / "index.html").is_file()
            mode = ["preview"] if production else []
            argv = [node, str(vite), *mode, "--host", "127.0.0.1", "--port", str(GAME_PORT), "--strictPort"]
            self.game = processes.ManagedProcess(argv, self.controller.root, logfile)
            self.game_detail = "Starting production preview" if production else "Starting development server"

    def game_status(self):
        with self.game_lock:
            if not self.game:
                return {"status": self.game_detail, "url": GAME_URL}
            code = self.game.process.poll()
            if code is not None:
                return {"status": f"Exited with code {code}", "url": GAME_URL}
            try:
                with urllib.request.urlopen(GAME_URL, timeout=0.5) as result:
                    if result.status == 200:
                        self.game_detail = "Serving locally"
            except (TimeoutError, urllib.error.URLError):
                pass
            return {"status": self.game_detail, "url": GAME_URL}

    def snapshot(self):
        return {**self.controller.snapshot(), "hardware": self.hardware, "game": self.game_status(),
                "assets": self.assets()}

    def assets(self):
        assets = []
        root = self.controller.root
        for path in (root / "assets").glob("*manifest*"):
            if path.is_file():
                assets.append({"name": path.relative_to(root).as_posix(), "size": path.stat().st_size})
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
                if self.game:
                    self.game.close()
                    self.game = None

    def open_game_when_ready(self):
        for _ in range(30):
            if self.game_status()["status"] == "Serving locally":
                webbrowser.open(GAME_URL)
                return
            if self.shutdown.wait(0.5):
                return
