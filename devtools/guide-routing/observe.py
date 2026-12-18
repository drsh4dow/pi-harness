"""Separate request-one offers from successful, model-initiated guide reads."""

import json
import re


def text(content):
    if isinstance(content, str):
        return content
    return "\n".join(
        block["text"]
        for block in content or []
        if block.get("type") in ("text", "input_text")
    )


def wire(request):
    messages = request.get("input", request.get("messages", []))
    system = [text(request.get("system")), text(request.get("instructions"))]
    user = []
    for item in messages:
        if item.get("role") in ("developer", "system"):
            system.append(text(item.get("content")))
        elif item.get("role") == "user":
            user.append(text(item.get("content")))
    return "\n".join(filter(None, system)), "\n".join(user)


def section(head, heading):
    match = re.search(
        rf"^## {heading}\n(.*?)(?=^## |^</?\w|\Z)", head, re.MULTILINE | re.DOTALL
    )
    return match[1] if match else ""


def offers(head):
    names = set()
    for block in re.findall(r"<skills>(.*?)</skills>", head, re.DOTALL):
        for group in re.findall(
            r"<available_skills\b[^>]*>(.*?)</available_skills>", block, re.DOTALL
        ):
            for name in re.findall(r"^- ([\w-]+)(?: \([^)]+\))?:", group, re.MULTILINE):
                names.add("skill:" + name)
    for name in re.findall(r"^- ([\w-]+):", section(head, "Playbooks"), re.MULTILINE):
        names.add("playbook:" + name)
    for title in re.findall(
        r"^- \*\*([^*]+)\*\*", section(head, "Principles"), re.MULTILINE
    ):
        slug = re.sub(r"[^\w -]", "", title.lower()).replace(" ", "-")
        if slug == "sequence-work-into-verifiable-units":
            slug = "sequence-verifiable-units"
        names.add("principle:" + slug)
    return names


def body(path):
    source = path.read_text()
    return re.sub(r"\A---\n.*?\n---\n", "", source, count=1, flags=re.DOTALL).strip()


class Guides:
    def __init__(self, home, repo):
        agent = home / ".pi/agent"
        self.home = home
        self.repo = repo
        self.paths = {}
        for folder in (agent / "skills", repo / ".pi/skills", home / ".agents/skills"):
            for path in folder.glob("*/SKILL.md"):
                self.paths[path.resolve()] = "skill:" + path.parent.name
        browser = agent.parent / "src/features/web/agent-browser/SKILL.md"
        if browser.exists():
            self.paths[browser] = "skill:agent-browser"
        for kind in ("principle", "playbook"):
            for path in (agent / "pstack" / (kind + "s")).glob("*.md"):
                self.paths[path.resolve()] = f"{kind}:{path.stem}"

        self.markers = {}
        for path, key in self.paths.items():
            for line in body(path).splitlines():
                marker = line.strip()
                if len(marker) < 12 or marker.startswith("#"):
                    continue
                if self.markers.setdefault(marker, key) != key:
                    self.markers[marker] = None

    def read(self, call):
        if call["error"] or not call["result"]:
            return set()
        if call["name"] == "read":
            name = call["args"]["path"].removeprefix("@")
            path = self.home / name[2:] if name.startswith("~/") else self.repo / name
            key = self.paths.get(path.resolve())
            return {key} if key else set()
        if call["name"] != "bash":
            return set()

        command = call["args"]["command"]
        reader = r"(?:^|[\s/;|&(])(?:cat|sed|head|tail|less|more|awk|nl|bat|rg|grep|python3?|node|bun|read)(?=\s|$)"
        if not re.search(reader, command):
            return set()
        reads = set()
        for line in call["result"].splitlines():
            marker = line.strip()
            if marker not in self.markers:
                marker = re.sub(r"^(?:[^:]+\.md:)?(?:\d+[: \t]+)?", "", marker).strip()
            key = self.markers.get(marker)
            if key and marker not in command:
                reads.add(key)
        return reads


def observe(run, events, guides, turn):
    run["events"].extend(events)
    if run["requests"]:
        run["head"], run["user"] = wire(run["requests"][0])
    started = False
    pending = {}
    assistant = {}
    for event in events:
        kind = event["type"]
        if kind == "message_end":
            message = event["message"]
            if message["role"] == "user":
                started = True
            elif started and message["role"] == "assistant":
                assistant = message
        if not started or kind not in ("tool_execution_start", "tool_execution_end"):
            continue

        ident = event["toolCallId"]
        if kind == "tool_execution_start":
            call = {
                "name": event["toolName"],
                "args": event["args"],
                "result": "",
                "error": True,
                "turn": turn,
                "id": ident,
                "nested": bool(event.get("parentToolCallId")),
                "paired": False,
            }
            run["calls"].append(call)
            pending[ident] = call
            continue

        call = pending.pop(ident, None)
        if not call or event["toolName"] != call["name"]:
            continue
        result = event["result"]
        call.update(
            paired=True,
            result=text(result.get("content")),
            error=event.get("isError") is True or result.get("isError") is True,
        )
        if call["name"] == "bash":
            status = (result.get("structuredContent") or {}).get("exit_code")
            call["exit"] = status
            if status is not None and status != 0:
                call["error"] = True
        call["reads"] = sorted(guides.read(call))
        run["reads"].update(call["reads"])

    run["reply"] = text(assistant.get("content"))
    run["replies"].append(run["reply"])
    return assistant


def injection(run, prompt):
    key = "writing-good-commits"
    leaf = run["home"] / ".pi/agent/skills" / key / "SKILL.md"
    content = body(leaf)
    tag = f'<skill name="{key}"'
    return (
        tag in run["user"]
        and content in run["user"]
        and run["user"].rstrip().endswith(prompt.split(" ", 1)[1])
        and tag not in run["head"]
        and content not in run["head"]
    )


def routing(slot, case, pairs, run):
    offered = offers(run["head"])
    need, ban = set(case["need"]), set(case["ban"])
    expected = set(need)
    for name, (positive, negative) in pairs.items():
        if slot in (positive, negative):
            key = "skill:" + name
            expected.add(key)
            (need if slot == positive else ban).add(key)

    failures = []
    if slot == "B1" and not injection(run, case["prompt"]):
        failures.append("not injected: skill:writing-good-commits")
    if slot == "D3":
        expected.add("skill:to-tickets")
    if slot in ("F3", "F4") and run["discovery"]:
        for skill in run["discovery"][0]:
            if not skill.get("disableModelInvocation"):
                expected.add("skill:" + skill["name"])

    if slot in ("B2", "B3"):
        request = json.dumps(run["requests"][0]) if run["requests"] else ""
        forbidden = ["omarchy-stub", "BAY7"]
        if slot == "B3":
            forbidden.append("receiving-slip")
        for token in forbidden:
            if token in request:
                failures.append("request 1 contains " + token)

    hidden = {
        "B1": ["writing-good-commits"],
        "D1": ["grill-with-docs"],
        "D2": ["grill-with-docs"],
        "E2": ["dunstify", "maintain-verification-skill"],
        "E3": ["prototype"],
        "F1": ["make-bot-ui"],
        "F2": ["dunstify"],
    }.get(slot, [])
    failures.extend("not offered: " + key for key in sorted(expected - offered))
    failures.extend(
        "offered: " + key for key in sorted(offered & {"skill:" + n for n in hidden})
    )
    reads = run["reads"]
    failures.extend("not read: " + key for key in sorted(need - reads))
    forbidden_reads = reads & ban
    if "only" in case:
        forbidden_reads.update(reads - set(case["only"]))
    failures.extend("forbidden read: " + key for key in sorted(forbidden_reads))
    return failures
