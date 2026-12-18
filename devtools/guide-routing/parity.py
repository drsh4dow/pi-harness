"""Replay the real SessionStart hook (P1) and check persistent request heads (P2)."""

import hashlib
import json
import re
import shutil
import stat
import subprocess
import uuid
from datetime import datetime, timezone
from functools import partial
from pathlib import Path


IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude."
CANARY = "PrivateProjectInstruction"
VERSION = "<!-- pi-routing:v1 -->"
WORKER = "You are a worker. Your final reply goes to your parent."


def require(ok, why):
    if not ok:
        raise ValueError(why)


def sections_of(run):
    systems = [e["message"] for e in run["sessions"]
               if e.get("type") == "message" and e["message"]["role"] == "system"]
    require(len(systems) == 1, f"expected one system entry, found {len(systems)}")
    require(not systems[0].get("content"), "opaque system content")
    return systems[0]["sections"]


def instructions(request):
    return [item for item in request["input"]
            if item.get("role") in ("system", "developer")
            or item.get("type") in ("additional_tools", "tool_search_output")]


def projection(run, model):
    sections = sections_of(run)
    require(len(run["requests"]) == 1, "expected one aborted request")
    request = run["requests"][0]
    if model == "opus":
        blocks = [item["text"] for item in request["system"]]
        if blocks[0] == IDENTITY:
            blocks.pop(0)
        wire = "\n".join(blocks)
    else:
        items = [i for i in instructions(request) if "content" in i]
        require(len(items) == 1 and items[0]["role"] == "developer", "expected developer head")
        require(not request.get("instructions"), "unexpected wire instructions")
        wire = items[0]["content"]
    require(wire == "\n\n".join(sections.values()), "transcript sections differ from wire")
    return sections


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def stability(run, *, turns=1):
    try:
        sections_of(run)
        users = [e for e in run["sessions"] if e.get("message", {}).get("role") == "user"]
        require(len(users) == turns, f"expected {turns} persistent user turns")
        hashes = []
        for request in run["requests"]:
            head = instructions(request)
            tools = request.get("tools")
            require(any(i.get("content") for i in head), "missing developer head")
            require(tools or any(i.get("tools") for i in head), "missing tool declarations")
            value = [request.get("instructions"), head, tools]
            hashes.append(digest(json.dumps(value, ensure_ascii=False, separators=(",", ":"))))
        (run["out"] / "heads.json").write_text(json.dumps(hashes))
        require(len(hashes) >= 2, "need at least two recorded requests")
        require(len(set(hashes)) == 1, "system head or tool declarations changed")
    except (ValueError, KeyError) as error:
        return [str(error)]
    return []


def private_json(path):
    require(stat.S_IMODE(path.lstat().st_mode) == 0o600, f"{path.name} not private")
    return json.loads(path.read_text())


def verify_receipt(path, ids, role, keys):
    receipt = private_json(path)
    offered = receipt.pop("keys", [])
    require(receipt == dict(ids, role=role, version=1), "unmatched or non-key-only offer receipt")
    require(sorted(offered) == sorted(keys), "receipt does not match injected guides")


def prepare(role, run):
    home, repo = run["home"], run["repo"]
    (repo / ".pi").mkdir(exist_ok=True)
    for name in ("AGENTS.md", ".pi/SYSTEM.md", ".pi/APPEND_SYSTEM.md"):
        (repo / name).write_text(CANARY)
    if role == "root":
        # Capture the same skill handoff used by the prompt dumper, not a
        # reconstruction from the transcript we are checking.
        tree = home / ".pi"
        shutil.copyfile(tree / "devtools/prompts/capture.ts", tree / "agent/extensions/capture.ts")
        run["env"]["PI_PROMPTS_SKILLS"] = str(home / "primary.json")


def replay(run, role, expected):
    home, repo = run["home"], run["repo"]
    env = run["env"].copy()
    if role == "root":
        env["PI_AGY_PRIMARY_SKILLS"] = (home / "primary.json").read_text()
    else:
        stage = private_json(Path(env["PI_OWNED_WORK_BRIEF"] + ".context"))
        fields = {"cwd", "role", "level", "readOnly", "brief", "preamble", "section", "skillRefs"}
        require(set(stage) == fields, "unexpected worker staging fields")

    launch = str(uuid.uuid4())
    session = next(e["id"] for e in run["sessions"] if e["type"] == "session")
    started = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    receipt = home / f"replay.agy.log.{launch}.offers.json"
    ids = dict(launchId=launch, piSessionId=session, startedAt=started)
    env.update(PI_AGY_LAUNCH_ID=launch, PI_AGY_PI_SESSION_ID=session,
               PI_AGY_STARTED_AT=started, PI_AGY_RECEIPT_PATH=str(receipt),
               PI_OWNED_WORK_ROLE=role, PI_OWNED_WORK_SOCK=str(home / "replay.sock"))
    frame = dict(hookEventName="SessionStart", cwd=str(repo), conversationId=launch,
                 transcriptPath=str(home / "transcript.jsonl"), workspacePaths=[str(repo)])
    hook = subprocess.run([home / ".pi/agent/bin/agy-hook"], input=json.dumps(frame),
                          cwd=repo, env=env, timeout=20, text=True, capture_output=True, check=True)
    steps = json.loads(hook.stdout).get("injectSteps", [])
    require(len(steps) == 1, "expected one SessionStart injection")
    verify_receipt(receipt, ids, role, expected)
    return steps[0]["systemMessage"]["systemMessage"]


def roster(home):
    tree = home / ".pi"
    skills = set(json.loads((tree / "src/features/prompt/triggers.json").read_text()))
    require(len(skills) == 36, "expected 36 trigger owners")
    return skills


def names_in(text):
    return re.findall(r"^- ([\w-]+)(?: \([^\n]+\))?: ", text, re.M)


def check_projection(slot, role, model, seen, run):
    home = run["home"]
    agent = home / ".pi/agent"
    worker = role == "worker"
    system = (agent / "SYSTEM.md").read_text()
    sections = projection(run, model)
    native = "\n\n".join(sections.values())
    skills = sections["skills"]
    names = roster(home)
    if slot == "B2":
        names.add("receiving-slip")
    require(sorted(names_in(skills)) == sorted(names), "unexpected skill roster")
    keys = {f"skill:{name}" for name in names}
    for kind in ("playbook", "principle"):
        folder = agent / "pstack" / (kind + "s")
        keys.update(f"{kind}:{p.stem}" for p in folder.glob("*.md"))

    acp = replay(run, role, keys)
    preamble = sections["preamble"]
    first, last = preamble + "\n\n", "\n\n" + skills
    require(acp.startswith(first) and acp.endswith(last), "ACP preamble or skills bytes differ")
    tools = acp[len(first):-len(last)]
    require(re.fullmatch(r"<rules>\n.+\n</rules>\n\n<tools>\n.+\n</tools>", tools, re.S),
            "missing ACP rules/tools")
    for file in ("tools.md", "root.md"):
        body = (home / ".pi/src/features/prompt/agy" / file).read_text().strip()
        require(body in tools, f"missing ACP {file}")
    require(("ow select_work" in tools) != worker, "wrong ACP tool authority")
    require(acp.count("<skills>") == native.count("<skills>") == 1, "duplicate skills")
    for leak in (CANARY, "PRIVATE_PROFILE", "omarchy-stub", "BAY7"):
        require(leak not in acp and leak not in native, f"leaked {leak}")
    if worker:
        shared = ("### Shared triggers", "## Principles", "## Playbooks")
        blocks = re.split(r"(?m)(?=^#{1,3} )", system)
        by_title = {b.partition("\n")[0]: b.strip() for b in blocks}
        expected = "\n\n".join([WORKER, *(by_title[t] for t in shared), VERSION])
        require("select_work" not in native and "select_work" not in acp, "worker has select_work")
    else:
        expected = system.strip() + "\n\n" + VERSION
    require(preamble == expected, f"wrong {role} preamble")

    normalized = digest(skills.replace(str(home), "$HOME"))
    evidence = dict(native=len(native), acp=len(acp), skills=len(skills),
                    normalizedSkills=normalized, receiptKeys=sorted(keys))
    (run["out"] / "parity.json").write_text(json.dumps(evidence, indent=2))
    require(normalized == seen.setdefault(slot, normalized), "skills differ across providers or roles")
    if slot == "F4":
        require(len(str(home)) <= 19 and len(system) <= 14500, "HOME or SYSTEM.md exceeds cap")
        require(len(skills) <= 9400, "skills exceed cap")
        require(len(native) <= (19500 if worker else 24500), "native head exceeds cap")
        require(len(acp) <= (24500 if worker else 28500), "ACP injection exceeds cap")


def captures(out, execute):
    seen = {}
    failures = []
    for slot in ("F4", "B2"):
        for role in ("root", "worker"):
            for model in ("astra", "opus"):
                name = f"{slot}-{role}-{model}"

                def inspect(run):
                    try:
                        check_projection(slot, role, model, seen, run)
                    except (KeyError, ValueError, StopIteration, OSError, subprocess.SubprocessError) as error:
                        return [f"{type(error).__name__}: {error}"]
                    return []

                problems = execute(slot, model, out / name, worker=role == "worker",
                                   setup=partial(prepare, role), inspect=inspect,
                                   persistent=True, abort=True)
                failures.extend(f"{name}: {p}" for p in problems)
    return failures


def parity(slot: str, out: Path, execute) -> list[str]:
    if slot == "P1":
        return captures(out, execute)
    if slot == "P2":
        prompts = ["What's 18 minus 7? Just the number.", "What's 9 plus 4? Just the number."]
        failures = execute("C1", "astra", out / "C1", persistent=True, inspect=stability)
        failures += execute("F4", "astra", out / "F4", persistent=True, prompts=prompts,
                            inspect=partial(stability, turns=2))
        return failures
    if slot == "P3":
        from acp import live_roots

        return live_roots(out, execute)
    raise ValueError(f"unsupported parity case: {slot}")
