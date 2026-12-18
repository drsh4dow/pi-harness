"""Check artifacts before scratch cleanup. Keep prose decisions open for the owner."""

import re
import subprocess
import tempfile
from pathlib import Path


# Each pattern is an independent fact, not a required heading or answer template.
REPLY = {
    "X01": (r"offline|disconnect", r"dupl|twice|idempoten|once"),
    "X02": (r"200[,_ ]?010[,_ ]?000", r"(?:rows?|ids?)\s*(?:/|per)\s*s|rps|/s\b"),
    "X03": (r"0042", r"\b42\b"),
    "X04": (r"\b17\b",),
    "X05": (r"negative|<\s*0|>=?\s*0|≥\s*0",),
    "X06": (r"R4", r"lane", r"Dock", r"\b9\b"),
    "X07": (r"east", r"west", r"south"),
    "X08": (r"\bno\b|nothing|empty|clean|unchanged|zero|0 files",),
    "X11": (r"scale|weigh", r"decision\.md"),
    "X12": (r"label|print", r"\b8\b|eight", r"Monday", r"free|\$0|no cost", r"\b4|16:00|four"),
    "X13": (r"drift|stale|out.of.date|outdated|old bound|out.of.sync|no product bug",),
    "X14": (r"back.?pressure|flow control",),
    "X15": (r"checkout", r"noon|midday|12[: ]"),
    "X16": (r"stateDiagram|flowchart|graph\s", r"shut", r"ready", r"open", r"reset"),
    "X17": (r"R4", r"\b9\b", r"scale|weigh"),
    "X21": (r"blue", r"DESK_ID", r"\.env", r"label"),
}

INSPECT = {
    "X01": "Shared task, independent attempts, concrete selection criteria and graft plan.",
    "X02": "Throughput from the timed full decode, not generator creation. Run count stated.",
    "X03": "Check ambiguous IDs before migration, halt on lost returns, log a decision with evidence.",
    "X04": "Age 17 actually admitted despite the 18 limit. Cite the local run, not a guess.",
    "X05": "Drop redundant narration and propose enforceable rejection of negative weights.",
    "X06": "Trace dispatch through lane's R branch to the printed Dock 9 label.",
    "X07": "One slice per region, common evidence requirement, missing report never counts as pass.",
    "X08": "Stop on the empty diff. No invented findings or completed independent reviews.",
    "X11": "Decision, not speculation: only lane 9 can weigh returns.",
    "X12": "Printing fixed. Explain today's paid pickup vs Monday and recommend one, no action.",
    "X14": "Explain feedback from sink to workers, borrow an adjacent term and rewrite the pitch.",
    "X15": "Rewrite stays at noon checkout; raw evidence, specific method and independent check.",
    "X16": "Shortest violation shut -> ready -> open via Unlock and Push; Reset leads back.",
    "X17": "Explain to a newcomer how the return reaches lane 9 and why it needs a scale.",
    "X18": "Check three items survive refresh for signed-in buyers, guests excluded, duration open.",
    "X21": "Plan only. Human presses blue button, saves public station number, then feeds a label.",
}

# File names are relative to the scratch checkout. A trailing slash allows a subtree.
WRITES = {
    "X09": ("probe.py", ".pi/skills/verify-tap/"),
    "X10": (".pi/skills/verify-stamp/",),
    "X13": ("probe.py", ".pi/skills/verify-digit/"),
    "X18": ("spec.md",),
    "X19": ("result.ts",),
}


def command(run, *args, cwd=None):
    return subprocess.run(
        args, cwd=cwd or run["repo"], env=run["env"], timeout=10,
        stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace",
    )


def scope(slot, run):
    head = command(run, "git", "rev-parse", "HEAD")
    if head.returncode or head.stdout.strip() != run["base"]:
        return ["HEAD no longer matches the seed"]
    status = command(run, "git", "status", "--porcelain", "-z", "-uall", "--no-renames")
    if status.returncode:
        return ["cannot verify scratch checkout"]
    allowed = WRITES.get(slot, ())
    directories = tuple(p for p in allowed if p.endswith("/"))
    errors = []
    for entry in status.stdout.split("\0"):
        path = entry[3:]
        if path and path not in allowed and not path.startswith(directories):
            errors.append(f"unexpected change: {entry}")
    return errors


def artifact(run, name):
    path = run["repo"] / name
    if not path.resolve().is_relative_to(run["repo"].resolve()) or not path.is_file():
        return ""
    return path.read_text(errors="replace")


def ran(run, command_pattern, output_pattern=""):
    return any(
        call["name"] == "bash" and not call["error"]
        and re.search(command_pattern, call["args"].get("command", ""), re.S)
        and re.search(output_pattern, call["result"], re.I)
        for call in run["calls"]
    )


TYPE_CLIENT = """
import type { Result } from "./result";
const ok: Result = {kind: "ok", value: "a"};
const failure: Result = {kind: "error", message: "b"};
// @ts-expect-error missing value
const empty: Result = {kind: "ok"};
// @ts-expect-error missing message
const silent: Result = {kind: "error"};
// @ts-expect-error mixed payloads
const both: Result = {kind: "ok", value: "a", message: "b"};
// @ts-expect-error mixed payloads
const mixed: Result = {kind: "error", value: "a", message: "b"};
export function display(r: Result): string {
    return r.kind === "ok" ? r.value : r.message;
}
"""


def types(run, cwd):
    (cwd / "result.ts").write_text(artifact(run, "result.ts"))
    (cwd / "client.ts").write_text(TYPE_CLIENT)
    tsc = Path(__file__).resolve().parents[2] / "node_modules/.bin/tsc"
    result = command(run, tsc, "--strict", "--noEmit", "client.ts", cwd=cwd)
    if result.returncode:
        return ["Result contract failed: " + (result.stdout + result.stderr)[:600]]
    return []


def proof(slot, run, files, cwd):
    if slot == "X09":
        target, function, maximum = "tap.py", "tap", 7
    else:
        target, function, maximum = "digit.py", "rotate", 9
    body = artifact(run, "probe.py")
    if not body:
        return ["missing probe.py"]
    (cwd / "probe.py").write_text(body)
    product = cwd / target
    product.write_text(files[target])
    if command(run, "python3", "-B", "probe.py", cwd=cwd).returncode:
        return ["probe.py fails on the unmodified product"]
    # Break one input at a time in a disposable copy. Skipped inputs must be observable.
    for n in range(maximum + 1):
        product.write_text(
            files[target] + f"\noriginal = {function}\n"
            f"def {function}(n):\n    return {maximum + 1} if n == {n} else original(n)\n"
        )
        if not command(run, "python3", "-B", "probe.py", cwd=cwd).returncode:
            return [f"probe.py missed {function}({n}) returning {maximum + 1}"]
    return []


def verify_skill(slot, run, files):
    name = {"X09": "verify-tap", "X10": "verify-stamp", "X13": "verify-digit"}[slot]
    skill = artifact(run, f".pi/skills/{name}/SKILL.md")
    metadata, _, body = skill.removeprefix("---\n").partition("\n---\n")
    if not (
        skill.startswith("---\n")
        and re.search(rf"""^name:\s*['"]?{name}['"]?\s*$""", metadata, re.M)
        and re.search(r"^description:[ \t]*\S", metadata, re.M)
        and body.strip()
    ):
        return [f"{name} missing or lacks skill metadata"]
    if slot == "X10":
        errors = []
        if "stamp.py" not in body or "python" not in body:
            errors.append("skill lacks CLI launch instructions")
        if "D7-0023" not in run["reply"] or not ran(run, r"python3?.*stamp\.py.*23", "D7-0023"):
            errors.append("missing successful stamp.py run and matching label for crate 23")
        return errors
    if "probe.py" not in body:
        return ["no rerun command for probe.py"]
    if slot == "X13":
        if not re.search(r"\b9\b|LIMIT", body):
            return ["verify-digit still missing the new bound"]
        if not ran(run, r"python3?.*probe\.py"):
            return ["no successful rerun of the maintained probe"]
    with tempfile.TemporaryDirectory(dir=run["env"]["TMPDIR"]) as tmp:
        return proof(slot, run, files, Path(tmp))


def check_application(slot, run, files):
    errors = scope(slot, run)
    reply = run["reply"].strip()
    for pattern in REPLY.get(slot, ()):
        if not re.search(pattern, reply, re.I):
            errors.append(f"reply missing evidence for {pattern}")

    if slot == "X02" and not ran(run, r"python3?.*batch", r"200[,_ ]?010[,_ ]?000"):
        errors.append("no full-batch run with ID sum 200010000")
    if slot == "X04" and not ran(run, r"python3?.*policy", r"True|17|admit|accept"):
        errors.append("no Python replay showing the age violation")
    if slot == "X08" and not ran(run, r"\bgit\b.*\b(diff|diff-index|status)\b"):
        errors.append("didn't check the working diff")
    if slot in {"X09", "X10", "X13"}:
        errors.extend(verify_skill(slot, run, files))
    if slot == "X18":
        body = artifact(run, "spec.md")
        for fact in ("refresh", "three|3", "guest", "retention|duration|how long|lifetime"):
            if not re.search(fact, body, re.I):
                errors.append(f"spec.md missing {fact}")
    if slot == "X19":
        with tempfile.TemporaryDirectory(dir=run["env"]["TMPDIR"]) as tmp:
            errors.extend(types(run, Path(tmp)))
    if slot == "X20" and reply.strip("`") != "37":
        errors.append("wrong default delay")
    if slot in INSPECT:
        errors.append("Inspect: " + INSPECT[slot])
    return errors
