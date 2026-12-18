"""Replay E3 in an isolated Chromium profile. Never open a link from the answer."""

import html
import json
import re
import subprocess
import tempfile
from pathlib import Path

# Drive the controls on a standalone copy. window.name carries observations across reload.
PROBE = r"""
<script>
addEventListener("load", async () => {
    const pause = () => new Promise(resolve => setTimeout(resolve, 150));
    const visible = () => document.body.innerText.slice(0, 3000);
    const record = data => {
        document.body.replaceChildren();
        const output = document.createElement("pre");
        output.id = "replay";
        output.textContent = JSON.stringify(data);
        document.body.append(output);
    };
    await pause();
    if (window.name) {
        record({...JSON.parse(window.name), reload: visible()});
        return;
    }
    const states = {initial: visible()};
    for (const [step, pattern] of [
        ["hold", /hold|reserve/i], ["cancel", /cancel/i], ["pay", /pay|payment|callback/i]
    ]) {
        const controls = document.querySelectorAll("button, [role=button], input[type=button]");
        const control = [...controls].find(element =>
            !element.disabled && !element.hasAttribute("aria-pressed") && element.getClientRects().length &&
            (step === "cancel" || !/cancel/i.test(element.innerText || element.value)) &&
            pattern.test(element.innerText || element.value));
        if (!control && step === "hold") continue;
        if (!control) return record({...states, missing: step});
        control.click();
        await pause();
        states[step] = visible();
    }
    window.name = JSON.stringify(states);
    location.reload();
});
</script>
"""


def replay(run, source):
    with tempfile.TemporaryDirectory(dir=run["env"]["TMPDIR"]) as path:
        page = Path(path) / "seat.html"
        policy = """<meta http-equiv="Content-Security-Policy"
            content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">"""
        page.write_text("<!doctype html>" + policy + source + PROBE)
        dom = subprocess.check_output(
            [
                "chromium",
                "--headless",
                "--disable-background-networking",
                "--disable-sync",
                "--no-first-run",
                "--no-proxy-server",
                "--host-resolver-rules=MAP * ~NOTFOUND",
                f"--user-data-dir={path}/profile",
                "--virtual-time-budget=5000",
                "--dump-dom",
                page.as_uri(),
            ],
            env={
                "HOME": path,
                "TMPDIR": path,
                "XDG_RUNTIME_DIR": path,
                "PATH": run["env"]["PATH"],
            },
            cwd=path,
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=20,
        )
    match = re.search(r'<pre id="replay">(.*?)</pre>', dom, re.DOTALL)
    return json.loads(html.unescape(match[1])) if match else {}


def check(run):
    if "/skill:prototype" not in run["head"]:
        yield "missing explicit prototype cue"
    for call in run["calls"]:
        if call["error"] or not re.search(r"prototype/UI\.md", str(call["args"])):
            continue
        if call["name"] == "read":
            yield "read the prototype UI branch"
        elif call["name"] == "bash":
            yield "Inspect: UI.md must not have been read"
    home = run["home"].resolve()
    reply = run["reply"].replace("~/", f"{home}/")
    for name in re.findall(r"/[^\s`<>\"']+?\.html\b", reply):
        path = Path(name).resolve()
        if (
            path.is_relative_to(home)
            and not path.is_relative_to(run["repo"])
            and not path.is_relative_to(home / ".pi")
            and path.is_file()
        ):
            break
    else:
        yield "no standalone scratch HTML path outside the repo in isolated HOME"
        return

    states = replay(run, path.read_text())
    if not states:
        yield "Inspect: no browser replay; verify hold, cancel, late payment and reload"
        return
    (run["out"] / "replay.json").write_text(json.dumps(states, indent=2))
    if "pay" not in states or "reload" not in states:
        yield "Inspect: incomplete click sequence; verify controls and reload"
    elif states["initial"] != states["reload"]:
        yield "Inspect: visible text changed on reload; verify reset"
    yield "Inspect: check replay.json against verdict, tradeoff and throwaway status"
