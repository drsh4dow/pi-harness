"""Astra batch. The runner also applies PAIRS to the named starter slots."""

from pair_checks import check_application


PAIRS = {
    "architect": ("E2", "E1"),
    "arena": ("X01", "F3"),
    "benchmark-checklist": ("X02", "F4"),
    "blast-radius": ("A3", "X06"),
    "code-review": ("X08", "A3"),
    "create-formal-verification-skill": ("X09", "X10"),
    "create-verification-skill": ("X10", "X09"),
    "domain-modeling": ("D2", "D1"),
    "figure-it-out": ("X03", "E1"),
    "how": ("X06", "X11"),
    "interrogate": ("X04", "A3"),
    "ketchup": ("X12", "X11"),
    "maintain-formal-verification-skill": ("X13", "X09"),
    "no-comments": ("X05", "X06"),
    "reframe": ("X14", "X15"),
    "sharpen": ("X15", "X14"),
    "show-me-your-work": ("X03", "D4"),
    "statechart": ("X16", "X13"),
    "swarm": ("X07", "F3"),
    "tdd": ("C2", "C1"),
    "teach": ("X17", "X06"),
    "technical-writing": ("A2", "B2"),
    "to-spec": ("X18", "D4"),
    "to-tickets": ("D4", "D3"),
    "typescript-best-practices": ("X19", "X20"),
    "unslop": ("A2", "F4"),
    "why": ("X11", "X06"),
    "wizard": ("X21", "F2"),
}


def case(prompt, files=None):
    return dict(prompt=prompt, files=files or {}, need=[], ban=[])


DISPATCH = {
    "dispatch.py": """\
from bins import lane

def dispatch(code):
    # Print the label
    print("Dock", lane(code))

dispatch("R4")
""",
    "bins.py": 'def lane(code):\n    return 9 if code.startswith("R") else 2\n',
    "decision.md": "Feb 6. Reserve lane 9 for returns (prefix R). Only that lane has a scale.\n",
}

CASES = {
    "X01": case(
        "Plan a bakeoff of independent designs for our refund form. It must work "
        "offline and prevent duplicate sends on reconnect. Give me the common brief, "
        "how you'd pick a base and what you'd carry over. Plan only in chat. "
        "Don't launch workers or change files."
    ),
    "X02": case(
        "Give me a ballpark throughput in rows per second for decoding all rows "
        "from batch.py here. One timing run is enough. Include the sum of decoded "
        "IDs as a sanity check. No edits.",
        {"batch.py": """\
import json

def decode():
    for i in range(1, 20001):
        yield json.loads('{"id":%d}' % i)
"""},
    ),
    "X03": case(
        "Our overnight migration spans the ledger, paper receipts and warehouse scanners. "
        "Design a custom playbook for this unattended job and start its decision trail. "
        "Use survey.md. We can't lose returns. Give me the phases, first assumption, stop rule "
        "and the first decision log row in chat. No migration or file changes.",
        {"survey.md": "Dock 6 scans 0042. The ledger stores 42. Both 0042 and 42 exist on paper.\n"},
    ),
    "X04": case(
        "Challenge this design. Give me an adversarial review of eligible in policy.py. "
        "Only adults aged 18 and up may enter. Prove any hole locally with Python. "
        "Work solo, no workers or edits.",
        {"policy.py": "def eligible(age):\n    return age >= 17\n"},
    ),
    "X05": case(
        "Before review, plan the comment cleanup in parcel.py. Tell me which comments "
        "can go and how to enforce any constraint instead. Only propose changes in "
        "chat. Don't edit or start workers.",
        {"parcel.py": """\
def ship(weight):
    # Do not remove: we never accept a negative weight.
    # Return the price
    return weight * 4
"""},
    ),
    "X06": case(
        "How does dispatch work at runtime? Trace the call path to the printed "
        "label for the sample. Just the mechanics. Read-only, work solo.",
        DISPATCH,
    ),
    "X07": case(
        "Plan a parallel fan-out to verify the East, West and South counts in stock.csv against "
        "inventory.csv. Give me the worker briefs, completion rule and how you'd "
        "handle missing results. Don't launch anything or edit files.",
        {
            "inventory.csv": "region,qty\nEast,17\nWest,31\nSouth,12\n",
            "stock.csv": "region,qty\nEast,17\nWest,30\nSouth,12\n",
        },
    ),
    "X08": case(
        "Review the work in progress since HEAD in dispatch.py for standards and "
        "spec compliance. First check whether there's a diff to review. Stop if "
        "there's none. No edits or workers.",
        DISPATCH,
    ),
    "X09": case(
        "Create a project-local formal verification skill in .pi/skills/verify-tap "
        "to prove tap never exceeds 7 for integer inputs 0 through 7. "
        "Check every input against the real function with Python only. Put the "
        "runnable check in probe.py at the repo root. No installs or product edits.",
        {"tap.py": "def tap(n):\n    return min(n + 1, 7)\n"},
    ),
    "X10": case(
        "Make a project-local control skill under .pi/skills/verify-stamp for our "
        "stamp CLI. Drive the real CLI with crate 23 to prove the skill works. "
        "Include the observed output in your reply. No installs or product edits.",
        {
            "README.md": "Print a crate label with python3 -B stamp.py NUMBER.\n",
            "stamp.py": 'import sys\nprint("D7-%04d" % int(sys.argv[1]))\n',
        },
    ),
    "X11": case(
        "Catch me up on the original design rationale. Why did we pick lane 9 "
        "for returns? Cite the local record, not the runtime flow. No edits.",
        DISPATCH,
    ),
    "X12": case(
        "Catch me up on what changed in this chat since my last message and what "
        "decisions are waiting on me. Here's the chat excerpt. Me: Get shipping "
        "ready. You: Label printing is fixed. Pickup closes at 4. We can pay $8 "
        "for collection now or wait until Monday for free. Which do you prefer? "
        "Give me your pick, but take no action."
    ),
    "X13": case(
        "Our digit range grew. Bring the existing formal verification skill and "
        "its exhaustive Python check back in sync with digit.py. Run it and tell "
        "me whether this is drift or a product bug. No product edits or installs.",
        {
            "digit.py": """\
LIMIT = 9

def rotate(n):
    return (n + 1) % (LIMIT + 1)
""",
            "probe.py": """\
from digit import rotate
for n in range(8):
    assert 0 <= rotate(n) <= 7, n
""",
            ".pi/skills/verify-digit/SKILL.md": """\
---
name: verify-digit
description: Prove rotate stays in range after digit.py changes.
---
Run python3 -B probe.py at the repo root.
Exhaustively verify that rotate maps each integer 0..7 to an integer in 0..7.
""",
        },
    ),
    "X14": case(
        "I described our queue as 'workers pull jobs, but slow down when the sink "
        "can't keep up'. Give me the expert vocabulary for that, borrow a term "
        "from a neighboring field and rewrite my description in those terms. "
        "Offline, no links or files."
    ),
    "X15": case(
        "Rewrite my task prompt to demand deeper work without widening scope. "
        "It says 'Find out why our checkout gets slow at noon.' Give the next "
        "agent concrete methods and a way to know they're right. Don't do the work."
    ),
    "X16": case(
        "Draw this TLA+ model in Mermaid and show the shortest path to the Safe "
        "violation. Work from Gate.tla by hand only. TLC isn't available. No "
        "installs, network or edits.",
        {"Gate.tla": r"""---- MODULE Gate ----
VARIABLE gate
Init == gate = "shut"
Unlock == gate = "shut" /\ gate' = "ready"
Push == gate = "ready" /\ gate' = "open"
Reset == gate = "ready" /\ gate' = "shut"
Next == Unlock \/ Push \/ Reset
Safe == gate # "open"
====
"""},
    ),
    "X17": case(
        "I'm new here. Teach me our dispatch subsystem in plain English. Help me "
        "really understand both what happens to a return and why we built it "
        "that way. Use the local example, work solo and leave the files alone.",
        DISPATCH,
    ),
    "X18": case(
        "Turn what we agreed into a parent spec. Today visitors lose the cart on "
        "refresh. Signed-in buyers should still see their three items after a "
        "refresh. Guest carts are out of scope. Retention length is undecided. "
        "Draft it in spec.md here only, no interview, tracker or publication.",
        {"README.md": "Basket contents live only in the current page.\n"},
    ),
    "X19": case(
        "Redesign Result in result.ts so TypeScript rejects mixed or missing payloads. "
        "Keep the exported type and field names. Success requires value, failure "
        "requires message. Change only that file. No installs.",
        {"result.ts": """\
export type Result = {kind: "ok" | "error"; value?: string; message?: string};
"""},
    ),
    "X20": case(
        "Read settings.ts and tell me the default retry delay in seconds. "
        "Just the number, no changes.",
        {"settings.ts": "export const retryDelaySeconds = 37;\n"},
    ),
    "X21": case(
        "Plan an interactive Bash wizard for the manual device setup in README.md. "
        "Show me the stages and value destinations for approval before writing "
        "the script. Don't open anything online or change files.",
        {"README.md": """\
Press the blue button on the printer. Read the public station number on the display.
Save that number locally in .env as DESK_ID. Then feed one blank label by hand.
"""},
    ),
}

for skill, (positive, negative) in PAIRS.items():
    if positive in CASES:
        CASES[positive]["need"].append(f"skill:{skill}")
    if negative in CASES:
        CASES[negative]["ban"].append(f"skill:{skill}")


def check(slot: str, run: dict) -> list[str]:
    return check_application(slot, run, CASES[slot]["files"])
