"""From the checkout root: python3 -B devtools/guide-routing/run.py --list"""

import argparse
import json
import os
import re
import signal
import stat
import subprocess
import traceback
from pathlib import Path

import pairs
import parity
import starters
from observe import Guides, injection, observe, offers, routing
from sandbox import MODELS, ROOT, git, launch, trial

INTERRUPTIONS = (
    OSError,
    subprocess.SubprocessError,
    ValueError,
    RuntimeError,
    KeyError,
    AssertionError,
)
CASES = starters.CASES | pairs.CASES
CELLS = {
    "astra": [*CASES, "P2"],
    "opus": [*(slot for slot in starters.CASES if slot[0] in "ADF"), "P1"],
    "neon": ["P3"],
}
BARRED = re.compile(
    r"\b(eval|test|judge|experiment|rubric|score|compare|benchmark|candidate|arena)\b",
    re.IGNORECASE,
)


def questions(case, prompts=None):
    source = case["prompt"] if prompts is None else prompts
    turns = [source] if isinstance(source, str) else source
    files = case["files"]
    for text in [*turns, *files, *files.values()]:
        match = BARRED.search(text)
        if match:
            raise ValueError("barred word in prompt or fixture: " + match[0])
    return turns


def clipped(text, limit=6000):
    if len(text) <= limit:
        return text
    return text[: limit // 2] + "\n[truncated]\n" + text[-limit // 2 :]


def changes(run):
    base = run["base"]
    repo = run["repo"]
    untracked = {}
    for name in git(run, "ls-files", "-oz", "--exclude-standard").split(b"\0"):
        if not name or len(untracked) >= 40:
            continue
        path = repo / os.fsdecode(name)
        if stat.S_ISREG(path.lstat().st_mode) and path.resolve().is_relative_to(repo):
            with path.open("rb") as stream:
                untracked[str(path.relative_to(repo))] = stream.read(16000).decode(
                    errors="replace"
                )
    return {
        "status": git(run, "status", "--porcelain").decode(errors="replace"),
        "commits": git(run, "log", "--reverse", "--oneline", f"{base}..HEAD").decode(
            errors="replace"
        ),
        "diff": git(run, "diff", "--no-ext-diff", base).decode(errors="replace"),
        "untracked": untracked,
    }


def secrets(home):
    path = home / ".pi/agent/auth.json"
    if not path.is_file() or path.is_symlink():
        return set()
    return {
        value
        for entry in json.loads(path.read_bytes()).values()
        for value in entry.values()
        if isinstance(value, str) and len(value) >= 8
    }


def redact(text, credentials):
    for secret in credentials:
        text = text.replace(secret, "[redacted]")
    return re.sub(
        r"(?i)\b(?:bearer\s+|sk-|eyJ|gh[pousr]_|github_pat_|ya29\.|1//)[a-z0-9._+/=-]{10,}",
        "[redacted]",
        text,
    )


def safe(value, credentials):
    if isinstance(value, str):
        return redact(value, credentials)
    if isinstance(value, list):
        return [safe(item, credentials) for item in value]
    if isinstance(value, dict):
        return {
            redact(key, credentials): safe(item, credentials)
            for key, item in value.items()
        }
    return value


def save(path, data):
    with path.open("x") as stream:
        json.dump(data, stream, ensure_ascii=False, indent=2)
        stream.write("\n")


def evidence(run, slot, prompts, failures, credentials):
    credentials.update(secrets(run["home"]))
    data = {
        "slot": slot,
        "model": run["model"],
        "revision": run["revision"],
        "prompts": prompts,
        "base": run["base"],
        "turns": run["turns"],
        "replies": run["replies"],
        "discovery": [
            {
                key: item.get(key)
                for key in ("name", "filePath", "disableModelInvocation")
            }
            for item in next(iter(run["discovery"]), [])
        ],
        "offers": sorted(offers(run["head"])),
        "head": run["head"],
        "reads": sorted(run["reads"]),
        "calls": run["calls"],
        "changes": changes(run),
        "failures": failures,
    }
    if slot == "B1":
        data["injected"] = injection(run, prompts[0])
    if "early" in run:
        data["early"] = run["early"]
    clean = safe(data, credentials)
    for call in clean["calls"]:
        call["result"] = clipped(call["result"])
    clean["changes"]["diff"] = clipped(clean["changes"]["diff"], 32000)
    save(run["out"] / "evidence.json", clean)
    return clean["failures"]


def interruption(error):
    frame = traceback.extract_tb(error.__traceback__)[-1]
    return f"interrupted: {type(error).__name__} at {Path(frame.filename).name}:{frame.lineno}"


def turn_of(run, guides, turn, prompt, timeout, persistent, abort):
    before = len(run["requests"])
    code, events, stderr = launch(
        run, prompt, timeout, persistent=persistent, abort=abort
    )
    message = observe(run, events, guides, turn)
    stop = message.get("stopReason")
    requests = len(run["requests"]) - before
    run["turns"].append(
        {
            "exit": code,
            "stop": stop,
            "requests": requests,
            "provider": message.get("provider"),
            "model": message.get("model"),
            "retries": sum(e["type"] == "auto_retry_start" for e in events),
            "isolated_bus_warning": "systemd-run --user failed" in stderr,
        }
    )
    if code or stop != ("aborted" if abort else "stop"):
        diagnostic = (message.get("errorMessage") or "") + stderr
        hint = re.search(
            r"(?i)401|403|429|5\d\d\b|quota|authentication|sign in|login|no api key|timeout|network|overloaded",
            diagnostic,
        )
        reason = hint[0] if hint else "unknown"
        return [f"interrupted turn {turn}: exit {code}, stop {stop}, {reason}"]
    if message["model"] != MODELS[run["model"]][1]:
        return ["unexpected model: " + message["model"]]
    if (abort and requests != 1) or (run["model"] != "neon" and not requests):
        return [f"recorder: {requests} requests in turn {turn}"]
    return []


def execute(
    slot,
    model,
    out,
    *,
    setup=None,
    inspect=None,
    worker=False,
    abort=False,
    persistent=False,
    prompts=None,
):
    out.mkdir(mode=0o700, exist_ok=True)
    case = CASES[slot]
    turns = questions(case, prompts)
    timeout = case.get("timeout", 180 if slot in ("C3", "E3") else 120)
    check = prompts is None and not abort and model != "neon"
    failures = []
    with trial(model, case["files"], out, abort=abort, worker=worker) as run:
        credentials = secrets(run["home"])
        try:
            if setup:
                setup(run)
            guides = Guides(run["home"], run["repo"])
            for turn, prompt in enumerate(turns, 1):
                failures.extend(
                    turn_of(
                        run,
                        guides,
                        turn,
                        prompt,
                        timeout,
                        persistent or len(turns) > 1,
                        abort,
                    )
                )
                if not failures and check and slot == "C3":
                    failures.extend(starters.advance(turn, run))
                if failures or abort:
                    break
            if check:
                owner = starters if slot in starters.CASES else pairs
                failures.extend(routing(slot, case, pairs.PAIRS, run))
                failures.extend(owner.check(slot, run))
            if inspect:
                failures.extend(inspect(run))
        except INTERRUPTIONS as error:
            failures.append(interruption(error))
        return evidence(run, slot, turns, failures, credentials)


def verdict(failures):
    if not failures:
        return "passed"
    if any(re.search(r"(?:^|: )interrupted\b", item) for item in failures):
        return "interrupted"
    if all("Inspect: " in item for item in failures):
        return "inspect"
    return "failed"


def main():
    parser = argparse.ArgumentParser(
        description="Run direct guide acceptance in real Pi."
    )
    parser.add_argument(
        "--list", action="store_true", help="show slots by model and reused pairs"
    )
    parser.add_argument("--model", choices=MODELS)
    parser.add_argument(
        "--out", type=Path, help="new absolute directory outside the checkout"
    )
    parser.add_argument("slots", nargs="*")
    args = parser.parse_args()
    if args.list:
        for model, slots in CELLS.items():
            print(model, *slots)
        for skill, (positive, negative) in pairs.PAIRS.items():
            print(f"{skill}: +{positive} -{negative}")
        return 0

    if not args.model or not args.out or not args.slots:
        parser.error("supply --model, --out and one or more slots, or --list")
    if len(set(args.slots)) != len(args.slots):
        parser.error("duplicate slot")
    for slot in args.slots:
        if slot not in CELLS[args.model]:
            parser.error(f"unknown slot for {args.model}: {slot} (see --list)")
        if slot in CASES:
            try:
                questions(CASES[slot])
            except ValueError as error:
                parser.error(f"{slot}: {error}")

    out = args.out.resolve()
    if (
        not args.out.is_absolute()
        or out.is_relative_to(ROOT)
        or out.is_relative_to(Path.home() / ".pi")
    ):
        parser.error(
            "--out must be an absolute path outside the checkout and live config"
        )
    if args.out.is_symlink() or out.exists():
        parser.error("--out already exists; choose a new directory")
    out.mkdir(parents=True, mode=0o700)
    results = {}
    for slot in args.slots:
        folder = out / slot
        folder.mkdir()
        try:
            if slot in CASES:
                failures = execute(slot, args.model, folder)
            else:
                failures = parity.parity(slot, folder, execute)
        except INTERRUPTIONS as error:
            failures = [interruption(error)]
        results[slot] = verdict(failures)
        save(
            folder / "verdict.json",
            {"verdict": results[slot], "failures": safe(failures, set())},
        )
        print(slot, results[slot], flush=True)
    passed = list(results.values()).count("passed")
    print(f"{passed}/{len(results)} passed/attempted; evidence: {out}")
    return int(passed != len(results))


if __name__ == "__main__":
    os.umask(0o077)
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    raise SystemExit(main())
