"""Spawn `node server/index.js` on a free port with a temp DATA_DIR; wait for /api/health; tear down.

Usage:
    with AppServer(env={"LVTT_DEV": "1"}) as srv:
        print(srv.url)            # http://127.0.0.1:PORT
        srv.get("/api/health")    # -> (status, headers, parsed_json_or_text)
Raises ServerMissing if server/index.js does not exist yet (the runner records SKIP, not FAIL).
"""
import json, os, shutil, signal, socket, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
ENTRY = ROOT / "server" / "index.js"
# v0.5.20: the developer sign-in and the sample accounts exist only in the test start (tests/support/server.mjs).
TEST_ENTRY = ROOT / "tests" / "support" / "server.mjs"


def entry_for(env):
    """The normal start when a test asks for the developer sign-in off; the test start otherwise."""
    off = env.get("LYRIANVTT_DEV_AUTH") == "0" or (env.get("NODE_ENV") == "production" and env.get("LYRIANVTT_DEV_AUTH") != "1")
    return ENTRY if off else TEST_ENTRY


class ServerMissing(RuntimeError):
    pass


class ServerFailed(RuntimeError):
    pass


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class AppServer:
    def __init__(self, env=None, data_dir=None, keep=False, timeout=20, port=None):
        self.env_extra = env or {}
        self.keep = keep
        self.timeout = timeout
        self.port = port or free_port()
        self._own_dir = data_dir is None
        self.data_dir = Path(data_dir) if data_dir else Path(tempfile.mkdtemp(prefix="lvtt-qa-"))
        self.proc = None
        self.log_path = self.data_dir / "_server.log"
        self.url = f"http://127.0.0.1:{self.port}"

    # ---- lifecycle
    def start(self):
        if not ENTRY.exists():
            raise ServerMissing(f"{ENTRY} does not exist yet")
        env = dict(os.environ)
        env.update({"PORT": str(self.port), "DATA_DIR": str(self.data_dir), "LYRIANVTT_DB": str(self.data_dir / "lyrianvtt.db"), "LYRIANVTT_HOST": "127.0.0.1", "NODE_ENV": "test"})
        env.update({k: str(v) for k, v in self.env_extra.items()})
        self._log = open(self.log_path, "ab")
        self.proc = subprocess.Popen(["node", str(entry_for(env))], cwd=str(ROOT), env=env, stdout=self._log, stderr=subprocess.STDOUT, start_new_session=True)
        t0 = time.time()
        last = None
        while time.time() - t0 < self.timeout:
            if self.proc.poll() is not None:
                raise ServerFailed(f"server exited early (code {self.proc.returncode}). Log tail:\n{self.log_tail()}")
            try:
                st, _, body = self.get("/api/health", timeout=1.5)
                if st == 200:
                    return self
                last = f"status {st}"
            except Exception as e:  # not up yet
                last = repr(e)
            time.sleep(0.15)
        self.stop()
        raise ServerFailed(f"/api/health never returned 200 within {self.timeout}s ({last}). Log tail:\n{self.log_tail()}")

    def restart(self):
        """Stop and start again on the same port + data dir (persistence tests)."""
        self._terminate()
        self._log.close()
        return self.start()

    def _terminate(self):
        if self.proc and self.proc.poll() is None:
            try:
                os.killpg(self.proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(self.proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                self.proc.wait(timeout=5)

    def stop(self):
        self._terminate()
        try:
            self._log.close()
        except Exception:
            pass
        if self._own_dir and not self.keep:
            shutil.rmtree(self.data_dir, ignore_errors=True)

    def log_tail(self, n=40):
        try:
            return "\n".join(self.log_path.read_text(errors="replace").splitlines()[-n:])
        except Exception:
            return ""

    def log_text(self):
        try:
            return self.log_path.read_text(errors="replace")
        except Exception:
            return ""

    def __enter__(self):
        return self.start()

    def __exit__(self, *a):
        self.stop()

    # ---- tiny http client (stdlib only; no redirects followed)
    def request(self, method, path, body=None, headers=None, timeout=10, cookie=None):
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        op = urllib.request.build_opener(NoRedirect)
        h = dict(headers or {})
        data = None
        if body is not None:
            if isinstance(body, (dict, list)):
                data = json.dumps(body).encode()
                h.setdefault("Content-Type", "application/json")
            elif isinstance(body, str):
                data = body.encode()
            else:
                data = body
        if cookie:
            h["Cookie"] = cookie
        req = urllib.request.Request(self.url + path, data=data, method=method, headers=h)
        try:
            r = op.open(req, timeout=timeout)
            raw = r.read()
            st, hd = r.status, r.headers
        except urllib.error.HTTPError as e:
            raw = e.read()
            st, hd = e.code, e.headers
        txt = raw.decode("utf-8", "replace")
        try:
            parsed = json.loads(txt)
        except Exception:
            parsed = txt
        return st, hd, parsed

    def get(self, path, **k):
        return self.request("GET", path, **k)

    def post(self, path, body=None, **k):
        return self.request("POST", path, body=body, **k)
