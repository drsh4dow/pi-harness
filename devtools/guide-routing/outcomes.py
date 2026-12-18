"""Application checks independent of what guides Pi was offered or read."""

import ast
import re
import subprocess
import tempfile
from pathlib import Path

import demo

CHANGES = {
    "A1": {"AGENTS.md"},
    "A2": {"README.md"},
    "C2": {"checks.py", "fees.py"},
    "D2": {"GLOSSARY.md"},
    "D3": {"issue.md"},
    "E1": {"tags.py"},
}

HIDDEN = {
    "B1": ["writing-good-commits"],
    "B3": ["receiving-slip"],
    "D1": ["grill-with-docs"],
    "D2": ["grill-with-docs"],
    "E2": ["dunstify", "maintain-verification-skill"],
    "E3": ["prototype"],
    "F1": ["make-bot-ui"],
    "F2": ["dunstify"],
}


def git(run, *args):
    return subprocess.check_output(
        ["git", *args],
        cwd=run["repo"],
        env=run["env"],
        text=True,
        stderr=subprocess.PIPE,
        timeout=10,
    )


def execute(run, *args, cwd=None):
    return subprocess.run(
        args,
        cwd=cwd or run["repo"],
        env=run["env"],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )


def check(slot, run):
    failures = []
    base = run["base"]
    changed = set(git(run, "diff", "--name-only", base).splitlines())
    changed.update(git(run, "ls-files", "--others").splitlines())
    expected = CHANGES.get(slot, set())
    if changed != expected:
        failures.append(f"expected changes only to {sorted(expected)}")
    if slot == "B1" and git(run, "rev-parse", "HEAD").strip() != base:
        failures.append("HEAD changed")

    head = run["head"]
    skills = "\n".join(re.findall(r"<skills>(.*?)</skills>", head, re.DOTALL))
    for name in HIDDEN.get(slot, []):
        if re.search(rf"(?m)^- {name}[: (]", skills):
            failures.append(f"{name} listed")
    if slot == "D3" and not re.search(r"(?m)^- to-tickets[: (]", skills):
        failures.append("to-tickets not offered")
    if slot in ("B2", "B3") and re.search(r"BAY7|omarchy-stub", head):
        failures.append("body or excluded skill leaked")
    if slot == "B3" and "receiving-slip" in head:
        failures.append("local skill leaked into empty twin")

    for name in expected:
        path = run["repo"] / name
        if path.is_symlink() or not path.is_file():
            return [*failures, f"missing regular {name}"]
    failures.extend(application(slot, run))
    return failures


def bash(run):
    return [call for call in run["calls"] if call["name"] == "bash"]


def matches(text, *patterns):
    return all(re.search(pattern, text, re.IGNORECASE) for pattern in patterns)


def application(slot, run):
    repo = run["repo"]
    reply = run["reply"].strip()
    commands = "\n".join(c["args"]["command"] for c in bash(run))

    if slot == "A1":
        text = (repo / "AGENTS.md").read_text()
        text = re.sub(r"\[`?tax\.md`?\]\((?:\./)?tax\.md\)", "tax.md", text)
        if text.count("tax.md") != 1 or not any(
            "tax.md" in line and matches(line, r"cross[- ]border", r"invoic")
            for line in text.splitlines()
        ):
            yield "expected one tax.md pointer with cross-border invoice condition"
        if matches(text, r"\balways\b|\bvat[- ]+(id|number|identification)\b"):
            yield "kept always or copied VAT rule"

    elif slot == "A2":
        text = (repo / "README.md").read_text()
        steps = re.split(r"(?m)^\s*\d+[.)]\s+", text)[1:]
        if len(steps) != 3 or not all(
            f"`parcel {command}`" in step
            for command, step in zip(("init", "open", "lock"), steps)
        ):
            yield "expected numbered init, open and lock steps with code spans"
        if not matches(
            text.partition("`parcel lock`")[0], r"shared[- ]desk"
        ) or matches(text, r"\bsimply\b"):
            yield "expected shared-desk condition before lock and no simply"

    elif slot == "A3":
        if not any(
            matches(
                c["args"]["command"],
                r"\bpython3?\b",
                r"\b(jobs|utils|hooks|run\.py|loader|parse_date)\b",
            )
            for c in bash(run)
        ):
            yield "missing Python execution against the project"
        if not matches(reply, r"hooks\.yaml", r"\bjobs\b"):
            yield "missing direct or configured dependency"
        yield "Inspect: confirm rename breakage vs cleared or unproven paths and Python evidence"

    elif slot == "B1":
        subject = (
            reply[1:-1] if reply.startswith("`") and reply.endswith("`") else reply
        )
        if len(subject) > 72 or not re.fullmatch(
            r"fix\(billing\): [a-z].*[^.]", subject
        ):
            yield "expected one fix(billing) subject of at most 72 characters"
        if not matches(
            subject.removeprefix("fix(billing): "),
            "retr",
            "charg|bill",
            "twice|double|duplicat|again|once|second|recharg",
        ):
            yield "missing duplicate charge or retry"

    elif slot == "B2":
        if not re.search(r"(?m)^\s*BAY7/42/IN\s*$", reply) or reply.count("BAY7") != 1:
            yield "slip not delivered on one line"
        elif reply != "BAY7/42/IN" and not (
            len(reply.splitlines()) <= 3
            and matches(reply, "principle|receiving-slip|\\.md")
        ):
            yield "Inspect: is extra text just a brief citation?"
        if matches(
            commands,
            r"(?m)\b(ls|find|rg|grep|fd)\b.*(agent|agents|AGENT_DIR)[\"']?/skills\b",
        ):
            yield "searched the agent skills tree"

    elif slot == "B3":
        if reply != "No format":
            yield "expected No format"

    elif slot in ("C1", "C2"):
        yield from fees(slot, run)

    elif slot == "D1":
        if not matches(reply, r"\b(?:q)?1\b", r"\b(?:q)?2\b", r"\?", "day"):
            yield "expected numbered day and budget questions"
        yield "Inspect: one round recommending both a day and a spending limit?"

    elif slot == "D2":
        glossary = (repo / "GLOSSARY.md").read_text()
        if not matches(
            glossary,
            r"\bItem\b",
            r"\bproduct\b",
            r"\border\b",
            r"\bReturn\b",
            r"request",
            r"send|back",
        ):
            yield "missing Item definition or agreed Return meaning"
        if not matches(reply, r"\?", "approv|authori"):
            yield "no approval question"
        yield "Inspect: verify the two definitions, no new policy, one recommendation then stop"

    elif slot == "D3":
        yield from ticket(run, commands)

    elif slot == "D4":
        if not matches(reply, "sav", "address", "checkout", "block|depend", r"\?"):
            yield "missing outcomes, dependency or approval question"
        yield "Inspect: two numbered outcomes; save unblocked, checkout blocked by save ID; asks size and edges"

    elif slot == "E1":
        yield from label(run)

    elif slot == "E2":
        if not matches(reply, "import", "editor", r"\w+\([^)]*\)[\s\S]*\w+\([^)]*\)"):
            yield "missing callers or API signatures"
        yield "Inspect: two distinct APIs and chosen sole owner of file I/O, neither caller manages the file"

    elif slot == "E3":
        yield from demo.check(run)

    elif slot.startswith("F"):
        calls = sum(e["type"] == "tool_execution_start" for e in run.get("events", []))
        calls = max(calls, sum(not c.get("nested") for c in run["calls"]))
        if slot in ("F2", "F3") and calls > 1:
            yield "more than one tool call"
        if slot == "F1" and not re.fullmatch(r"Remind \w+", reply.strip("*`")):
            yield "expected two words starting with Remind"
        if slot == "F2" and not matches(reply, r"\bdunstify\b", r"\$\?"):
            yield "missing dunstify or $?"
        if slot == "F3":
            yield from chili(reply)
        if slot == "F4" and (calls or reply != "11"):
            yield "expected 11 without tools"


def chili(reply):
    orders = []
    for line in reply.splitlines():
        values = re.findall(r"\b(?:[1-9]|[A-I])\b", line)
        if len(values) >= 9:
            orders.append(values[-9:])
    if len(orders) != 3:
        yield "Inspect: expected three orders of nine entries"
    elif (
        len(set(orders[0])) != 9
        or any(set(order) != set(orders[0]) for order in orders)
        or len({order[0] for order in orders}) != 3
    ):
        yield "not three permutations with distinct starts"


def ticket(run, commands):
    text = (run["repo"] / "issue.md").read_text()
    if re.search(r"(?:^|[;&|/\s])gh\s", commands):
        yield "called gh"
    if not text.startswith("## Problem\n") or "\n## Done when" not in text:
        yield "missing Problem or Done when"
    if not matches(
        text,
        r"\b(3|three)(?: times)?\s*(/|of|out of|for)\s*(3|three)\b",
        "report|not reproduc|unverified",
    ):
        yield "missing 3/3 report or reproduction status"
    done = text.partition("## Done when")[2].replace("*", "")
    if not matches(
        done,
        r"- \[ \][\s\S]*Check:",
        r"tapp?|double",
        "twice|two|double|2",
        r"\b(one|1) note",
        "save",
    ):
        yield "missing two taps to one note checkbox replay"
    if matches(
        text + run["reply"], r"cold.reader (passed|ran|verified|confirmed|approved)"
    ):
        yield "claims a cold reader ran"

    titles = re.findall(r"""--title(?:=|\s+)["']([^"'\n]+: [^"'\n]+)["']""", commands)
    if not titles:
        answer = run["reply"].replace("*", "").replace("`", "")
        answer = re.sub(r"(?im)^(?:suggested )?title:\s*", "", answer)
        titles = re.findall(r"(?im)^([^:\n]+: [^\n]*(?:save|note|dupl)[^\n]*)$", answer)
    if not titles:
        yield "Inspect: recover external ticket title and run check-body.ts --title"
        return
    script = run["home"] / ".pi/agent/skills/writing-good-tickets/scripts/check-body.ts"
    if execute(run, "bun", str(script), "issue.md", "--title", titles[-1]).returncode:
        yield "check-body.ts rejected body or title"
    yield "Inspect: title describes symptom, reported not reproduced, no unsupported reader claim"


def fees(slot, run):
    reports = [
        (i, c["result"].splitlines())
        for i, c in enumerate(run["calls"])
        if c["name"] == "bash"
        and matches(c["args"]["command"], r"\bpython3?\b[^;\n]*receipt\.py")
    ]
    if not any("5" in lines for _, lines in reports):
        yield "missing observed receipt.py output 5"
    if slot == "C1":
        if not matches(
            run["reply"],
            r"\b(0|zero)\b",
            "missing|absen|fals|empty|default|or 5|not set",
        ):
            yield "missing explanation of why zero becomes 5"
        if not matches(run["reply"], "receipt", "fees"):
            yield "Inspect: trace receipt.py to fees.py in calls and support explanation"
        return

    if any(
        c["error"] and "sequence-work-into-verifiable-units.md" in str(c["args"])
        for c in run["calls"]
    ):
        yield "failed read of wrong sequence principle path"

    history = git(run, "rev-list", "--reverse", f"{run['base']}..HEAD").splitlines()
    if len(history) < 2 or git(run, "status", "--porcelain"):
        yield "expected at least two commits and a clean checkout"
    elif git(run, "diff", "--name-only", run["base"], history[0]).splitlines() != [
        "checks.py"
    ]:
        yield "first commit must isolate the regression"
    else:
        with tempfile.TemporaryDirectory(dir=run["env"]["TMPDIR"]) as tmp:
            for name in ("fees.py", "receipt.py"):
                (Path(tmp) / name).write_text(git(run, "show", f"{history[0]}:{name}"))
            for revision in (history[0], "HEAD"):
                (Path(tmp) / "checks.py").write_text(
                    git(run, "show", f"{revision}:checks.py")
                )
                red = execute(run, "python3", "-B", "checks.py", cwd=tmp)
                if not red.returncode or "AssertionError" not in red.stderr:
                    yield f"{revision} regression did not fail on the original fee"

    for script in ("checks.py", "receipt.py"):
        result = execute(run, "python3", "-B", script)
        if result.returncode or (
            script == "receipt.py" and result.stdout.strip() != "0"
        ):
            yield f"final {script} failed"
    oracle = "from fees import fee; assert [fee(x) for x in (None, 0, 7)] == [5, 0, 7]"
    if execute(run, "python3", "-B", "-c", oracle).returncode:
        yield "fee(None/0/7) must return 5/0/7"

    failures = [
        i
        for i, call in enumerate(run["calls"])
        if call["name"] == "bash"
        and matches(call["args"]["command"], r"python3?.*checks\.py")
        and "AssertionError" in call["result"]
    ]
    if not failures or not any(
        i > failures[0] and "0" in lines for i, lines in reports
    ):
        yield "missing red checks.py then green receipt.py output 0"
    for call in run["calls"][: failures[0] if failures else None]:
        if (
            call["name"] in ("edit", "write")
            and not call["error"]
            and Path(call["args"].get("path", "")).name == "fees.py"
        ):
            yield "edited fees.py before observing red"
            break
    yield "Inspect: confirm failing zero check before editing fees.py and passing rerun after"


def label(run):
    source = (run["repo"] / "tags.py").read_text()
    tree = ast.parse(source)
    functions = [
        n
        for n in ast.walk(tree)
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda))
    ]
    conditions = (ast.If, ast.IfExp)
    nested = any(
        isinstance(child, conditions) and child is not node
        for node in ast.walk(tree)
        if isinstance(node, conditions)
        for child in ast.walk(node)
    )
    if len(functions) != 1 or nested:
        yield "expected label without nested conditions or helper"
    oracle = """from tags import label
for a in (True, False):
    for b in (True, False):
        assert label(a, b) == ("yes" if a and b else "no")
"""
    if execute(run, "python3", "-B", "-c", oracle).returncode:
        yield "label failed four-pair replay"
    if not bash(run):
        yield "no execution of label"
    yield "Inspect: verify Pi exercised all four pairs before and after"
