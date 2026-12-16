#!/usr/bin/env python3
"""The door to the phone of an emulator machine, for the run it was made for (apps/runner/src/emulator.ts).

Every request carries the machine's secret, which the engine put in its metadata and gave to the run alone:

  GET  /health                      200 once the phone has booted
  POST /maestro {name, arguments}   one tool of Maestro's own MCP server (TOOLS), on this phone
  PUT  /flows                       a tar: the folder the next `run` takes its flow files from
  PUT  /install                     an APK, installed over what is there
  GET  /log?lines=N&level=E         the phone's log
  POST /reset                       the phone as it was when the machine started

A slow answer is JSON behind spaces, one every few seconds, so that nobody between takes it for dead.
Standard library only.
"""

import hmac
import io
import json
import os
import pwd
import queue
import shutil
import subprocess
import tarfile
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PHONE = "emulator-5554"
PORT = int(os.environ.get("EMULATOR_PORT", "8080"))
FLOWS = os.environ.get("EMULATOR_FLOWS", "/opt/emulator/flows")
# The rest of Maestro's tools are for its cloud, or for a person in front of a screen.
TOOLS = {"inspect_screen", "take_screenshot", "run", "cheat_sheet"}
MAX_APK = 600 * 1024 * 1024
MAX_FLOWS = 50 * 1024 * 1024
MAX_JSON = 1024 * 1024
TOOL_SECONDS = 20 * 60
BEAT_SECONDS = 10


class Failed(Exception):
    """What the agent is told went wrong."""


class Maestro:
    """Maestro's MCP server, kept running: starting it for each call would cost seconds."""

    # Without its viewer: a web page nobody can open, which an app in the phone could reach and the agent is told to share.
    def __init__(self, command=("maestro", "mcp", "--no-viewer")):
        self.command = list(command)
        self.lock = threading.Lock()
        self.child = None
        self.lines = None
        self.next_id = 0

    def _start(self):
        child = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        lines = queue.Queue()

        def read():
            for line in child.stdout:
                lines.put(line)
            lines.put(None)

        threading.Thread(target=read, daemon=True).start()
        self.child, self.lines = child, lines
        self._ask("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "ghostaff", "version": "1"}}, 60)
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _send(self, message):
        self.child.stdin.write(json.dumps(message) + "\n")
        self.child.stdin.flush()

    def _ask(self, method, params, seconds):
        self.next_id += 1
        mine = self.next_id
        self._send({"jsonrpc": "2.0", "id": mine, "method": method, "params": params})
        while True:
            line = self.lines.get(timeout=seconds)
            if line is None:
                raise OSError("Maestro stopped")
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if message.get("id") == mine and "method" not in message:
                if "error" in message:
                    raise Failed(str(message["error"].get("message", "Maestro refused the call")))
                return message["result"]

    def stop(self):
        if self.child:
            self.child.kill()
            self.child.wait()
            self.child = None

    def call(self, name, arguments):
        with self.lock:
            try:
                if not self.child or self.child.poll() is not None:
                    self._start()
                return self._ask("tools/call", {"name": name, "arguments": arguments}, TOOL_SECONDS)
            except (OSError, queue.Empty) as e:
                # Whatever it was doing is lost: the next call starts another.
                self.stop()
                raise Failed("Maestro stopped or took too long; try again") from e


def adb(*args, seconds=60, binary=False):
    done = subprocess.run(["adb", "-s", PHONE, *args], capture_output=True, timeout=seconds)
    out = done.stdout if binary else (done.stdout + done.stderr).decode("utf-8", "replace").strip()
    if done.returncode:
        raise Failed(out if isinstance(out, str) and out else "adb failed")
    return out


def booted():
    try:
        return adb("shell", "getprop", "sys.boot_completed", seconds=10) == "1"
    except (Failed, subprocess.TimeoutExpired):
        return False


def maestro_arguments(name, given):
    """The call as Maestro gets it: always this phone, and flow files only from the folder the run sent."""
    if name not in TOOLS:
        raise Failed(f"there is no tool {name}")
    if not isinstance(given, dict):
        raise Failed("arguments must be an object")
    args = {k: v for k, v in given.items() if k in ("yaml", "files", "env")} if name == "run" else {}
    if name == "run" and "files" in args:
        files = args["files"]
        if not isinstance(files, list) or not files or not all(isinstance(f, str) for f in files):
            raise Failed("files must be a list of names")
        root = os.path.realpath(FLOWS)
        args["files"] = []
        for f in files:
            path = os.path.realpath(os.path.join(root, f))
            if not path.startswith(root + os.sep) or not os.path.isfile(path):
                raise Failed(f"{f} is not in the folder that was sent")
            args["files"].append(path)
    if name != "cheat_sheet":
        args["device_id"] = PHONE
    return args


def take_flows(body):
    shutil.rmtree(FLOWS, ignore_errors=True)
    os.makedirs(FLOWS)
    with tarfile.open(fileobj=io.BytesIO(body)) as tar:
        tar.extractall(FLOWS, filter="data")


class Door(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    secret = b""
    maestro = None

    def log_message(self, *_):
        pass

    def _allowed(self):
        given = (self.headers.get("Authorization") or "").encode()
        return bool(self.secret) and hmac.compare_digest(given, b"Bearer " + self.secret)

    def _plain(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        # What was not read of the request would pass for the next one.
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True

    def _length(self, most):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            raise Failed("empty")
        if length > most:
            raise Failed(f"too big: {length} bytes of at most {most}")
        return length

    def _slow(self, work):
        """Runs `work`, with a space every BEAT_SECONDS until it has an answer."""
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        result = {}

        def do():
            try:
                result["body"] = {"ok": True, "result": work()}
            except Failed as e:
                result["body"] = {"ok": False, "error": str(e)}
            except subprocess.TimeoutExpired:
                result["body"] = {"ok": False, "error": "the phone took too long"}
            except Exception as e:  # its type only: the rest is ours to fix, not the agent's
                result["body"] = {"ok": False, "error": f"the machine failed ({type(e).__name__})"}

        worker = threading.Thread(target=do, daemon=True)
        worker.start()
        while worker.is_alive():
            worker.join(BEAT_SECONDS)
            if worker.is_alive():
                self.wfile.write(b" ")
                self.wfile.flush()
        self.wfile.write(json.dumps(result["body"]).encode())

    def _handle(self):
        if not self._allowed():
            return self._plain(401, {"ok": False, "error": "unauthorized"})
        url = urlsplit(self.path)
        route = (self.command, url.path)
        try:
            if route == ("GET", "/health"):
                return self._plain(200 if booted() else 503, {"ok": True})
            if route == ("POST", "/maestro"):
                body = json.loads(self.rfile.read(self._length(MAX_JSON)))
                name = body.get("name") if isinstance(body, dict) else None
                args = maestro_arguments(name, body.get("arguments") or {} if isinstance(body, dict) else {})
                return self._slow(lambda: self.maestro.call(name, args))
            if route == ("PUT", "/flows"):
                body = self.rfile.read(self._length(MAX_FLOWS))
                return self._slow(lambda: take_flows(body))
            if route == ("PUT", "/install"):
                return self._install(self._length(MAX_APK))
            if route == ("GET", "/log"):
                asked = parse_qs(url.query)
                lines = min(max(int(asked.get("lines", ["300"])[0]), 1), 5000)
                level = asked.get("level", ["I"])[0]
                if level not in ("V", "D", "I", "W", "E"):
                    raise Failed("level is one of V, D, I, W, E")
                return self._slow(lambda: adb("logcat", "-d", "-v", "time", "-t", str(lines), f"*:{level}"))
            if route == ("POST", "/reset"):
                return self._slow(self._reset)
        except (Failed, ValueError) as e:
            return self._plain(400, {"ok": False, "error": str(e)})
        return self._plain(404, {"ok": False, "error": "not found"})

    do_GET = do_POST = do_PUT = _handle

    def _install(self, length):
        with tempfile.NamedTemporaryFile(suffix=".apk") as apk:
            left = length
            while left:
                part = self.rfile.read(min(left, 1 << 20))
                if not part:
                    raise Failed("the file did not arrive whole")
                apk.write(part)
                left -= len(part)
            apk.flush()
            self._slow(lambda: adb("install", "-r", apk.name, seconds=300))

    def _reset(self):
        with self.maestro.lock:
            self.maestro.stop()
            said = adb("emu", "avd", "snapshot", "load", "default_boot", seconds=180)
            if "OK" not in said:
                raise Failed(said or "the phone did not go back")


def become(user):
    """Root no more, once it has read the secret: Maestro runs scripts the agent writes, and must not be able to."""
    if user:
        who = pwd.getpwnam(user)
        os.initgroups(user, who.pw_gid)
        os.setgid(who.pw_gid)
        os.setuid(who.pw_uid)


def main():
    with open(os.environ["EMULATOR_SECRET_FILE"], "rb") as f:
        Door.secret = f.read().strip()
    if len(Door.secret) < 32:
        raise SystemExit("no secret for this machine")
    become(os.environ.get("EMULATOR_DOOR_USER"))
    Door.maestro = Maestro()
    ThreadingHTTPServer(("0.0.0.0", PORT), Door).serve_forever()


if __name__ == "__main__":
    main()
