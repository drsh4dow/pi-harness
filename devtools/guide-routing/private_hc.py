"""Observe context labels on a disposable terminal, including writes before shutdown clears it."""

import json
import os
import shutil
import socket
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path


def connect(path):
    sock = socket.socket(socket.AF_UNIX)
    sock.settimeout(5)
    sock.connect(str(path))
    return sock


def send(sock, method, **params):
    request = dict(id=1, method=method, params=params)
    sock.sendall((json.dumps(request) + "\n").encode())


def result(stream):
    message = json.loads(stream.readline())
    if "error" in message:
        raise RuntimeError("private hc rejected request")
    return message["result"]


def call(path, method, **params):
    with connect(path) as sock, sock.makefile("rb") as stream:
        send(sock, method, **params)
        return result(stream)


@contextmanager
def private_hc(run):
    env = run["env"]
    runtime = Path(env["XDG_RUNTIME_DIR"]).resolve()
    if not runtime.is_relative_to(run["home"]) or str(runtime) == os.getenv("XDG_RUNTIME_DIR"):
        raise ValueError("expected a private runtime directory")
    path = runtime / "herdr-core/parcel.sock"
    env.update(HC_SESSION="parcel", HC_SOCKET=str(path), HC_TERMINAL_SOCKET=str(path))
    binary = shutil.which("herdr-core")
    if not binary:
        raise FileNotFoundError("herdr-core is required for P3")
    core = subprocess.Popen([binary, "serve"], env=env, cwd=run["home"], start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    stop = None
    try:
        for _ in range(100):
            if path.is_socket() or core.poll() is not None:
                break
            time.sleep(.05)
        if not path.is_socket() or core.poll() is not None:
            raise RuntimeError("private herdr-core did not start")

        stop = connect(path)
        address = call(path, "terminal.run", name="parcel", no_parent=True, no_notify=True,
                       argv=["sleep", "180"], cwd=str(run["home"]), labels={}, env={})["address"]
        env["HC_TERMINAL_ID"] = address
        with connect(path) as sock, sock.makefile("rb") as events:
            send(sock, "events.subscribe", labels={})
            result(events)

            def labels():
                # Bound the read at a known event, not a sleep or a quiet interval.
                call(path, "terminal.label", terminal=address, labels={"parcel.done": "yes"})
                seen = []
                for line in events:
                    event = json.loads(line)
                    if event.get("method") == "missed":
                        break
                    params = event.get("params", {})
                    if params.get("terminal") != address or params.get("type") != "labels":
                        continue
                    values = params["data"]["labels"]
                    if values.get("parcel.done") == "yes":
                        return seen
                    if values.get("pi.context"):
                        seen.append(json.loads(values["pi.context"]))
                raise RuntimeError("incomplete private hc event stream")

            yield labels
    finally:
        try:
            if stop is not None:
                with stop:
                    send(stop, "server.stop")
            else:
                core.terminate()
        finally:
            try:
                core.wait(timeout=5)
            except subprocess.TimeoutExpired:
                core.kill()
                core.wait()
