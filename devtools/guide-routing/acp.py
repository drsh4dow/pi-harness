"""Neon root acceptance. ACP executes tools inside agy, outside Pi's tool loop."""

import json
import re
from contextlib import ExitStack
from pathlib import Path

from private_hc import private_hc


def configure(run):
    home = run["home"]
    config = Path(run["env"]["XDG_CACHE_HOME"]) / "pi-agent/agy/gemini/config"
    if home == Path.home() or not config.resolve().is_relative_to(home):
        raise ValueError("expected a private agy config")
    config.mkdir(mode=0o700, parents=True)
    (config / "config.json").write_text('{"plugins":{"pi-harness":{"enabled":true}}}\n')
    (config / "mcp_config.json").write_text('{"mcpServers":{}}\n')

    # Tee hook inputs within the disposable archive. PostToolUse gives a
    # completion and error status that the planner's tool_calls don't carry.
    (home / "frames").mkdir(mode=0o700)
    hook = home / ".pi/agent/bin/agy-hook"
    hook.rename(hook.with_name("original-hook"))
    hook.write_text("""#!/bin/sh
set -eu
frame=$(mktemp "$HOME/frames/call.XXXXXXXX")
tee "$frame" | "$HOME/.pi/agent/bin/original-hook"
""")
    hook.chmod(0o700)


def conversation(home):
    frames = [json.loads(p.read_bytes()) for p in (home / "frames").glob("call.*")]
    starts = [f for f in frames if f["hookEventName"] == "SessionStart"]
    if len(starts) != 1:
        raise ValueError(f"expected one ACP SessionStart, found {len(starts)}")
    start = starts[0]
    transcript = Path(start["transcriptPath"]).with_name("transcript_full.jsonl").resolve()
    if not transcript.is_relative_to(home):
        raise ValueError("ACP transcript outside isolated home")
    with transcript.open("rb") as stream:
        rows = [json.loads(line) for line in stream]
    posts = [f for f in frames if f["hookEventName"] == "PostToolUse"
             and f["conversationId"] == start["conversationId"]]
    return rows, sorted(posts, key=lambda f: f["stepIdx"])


def target(call):
    name, args = call["name"], call["args"]
    if name == "read_file":
        return "read", {"path": args["Path"]}
    if name == "run_command":
        return "bash", {"command": args["CommandLine"]}
    return name, args


def calls_from(rows, posts):
    user = False
    for row in rows:
        if row["type"] == "USER_INPUT":
            user = True
        if not user or row["type"] != "PLANNER_RESPONSE":
            continue
        for item in row.get("tool_calls", []):
            name, args = target(item)
            call = dict(name=name, args=args, result="", error=True, turn=1, nested=False,
                        paired=False, id=None)
            if name in ("bash", "read"):
                match = next((p for p in posts if p["stepIdx"] > row["step_index"]
                              and target(p["toolCall"]) == (name, args)), None)
                if match is not None:
                    posts.remove(match)
                    result = match.get("result", "")
                    failed = bool(match.get("error"))
                    if name == "bash":
                        failed |= not result.startswith("Command exited with code 0.")
                    call.update(result=re.sub(r"(?m)^\d+: ", "", result), error=failed,
                                paired=True, id=match["toolCall"]["id"])
            yield call


def check_labels(slot, labels):
    loaded = {f'{item["kind"]}:{item["name"]}' for label in labels for item in label["loaded"]}
    if slot == "A1" and "skill:writing-for-agents" not in loaded:
        return ["pi.context did not record writing-for-agents"]
    if slot == "F2" and loaded:
        return ["pi.context recorded guides on F2"]
    return []


def inspect_root(slot, run, labels):
    import observe
    import starters

    rows, posts = conversation(run["home"])
    run["head"] = "\n".join(row.get("content", "") for row in rows if row["type"] == "SYSTEM_MESSAGE")
    failures = check_labels(slot, labels)
    if "<skills>" not in run["head"]:
        failures.append("no injected ACP skills")
    if not any(row["type"] == "PLANNER_RESPONSE" for row in rows):
        failures.append("missing ACP planner response")
    guides = observe.Guides(run["home"], run["repo"])
    calls = list(calls_from(rows, posts))
    run["calls"] = calls
    run["reads"] = set()
    for call in calls:
        call["reads"] = sorted(guides.read(call))
        run["reads"].update(call["reads"])

    if not labels and any(c["paired"] and not c["error"] for c in calls):
        failures.append("successful reader call but no pi.context update")
    if posts:
        failures.append("unmatched ACP PostToolUse")
    if any(c["name"] in ("read", "bash") and not c["paired"] for c in calls):
        failures.append("missing ACP PostToolUse")
    failures.extend(observe.routing(slot, starters.CASES[slot], {}, run))
    failures.extend(starters.check(slot, run))
    return failures


def live_roots(out, execute):
    failures = []
    for slot in ("A1", "F2"):
        with ExitStack() as stack:
            def setup(run):
                configure(run)
                run["labels"] = stack.enter_context(private_hc(run))

            def inspect(run):
                try:
                    labels = run.pop("labels")()
                    (run["out"] / "context.json").write_text(json.dumps(labels, indent=2))
                    return inspect_root(slot, run, labels)
                except ValueError as error:
                    return [str(error)]
                finally:
                    stack.close()

            errors = execute(slot, "neon", out / slot, setup=setup, inspect=inspect)
            failures.extend(f"{slot}: {error}" for error in errors)
    return failures
