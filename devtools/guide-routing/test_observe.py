import tempfile
import unittest
from pathlib import Path

from observe import Guides, observe, offers, routing, wire

HEAD = """## Principles
- **Attack the Premise.** Check the assumption.
- **Sequence Work into Verifiable Units** (sequence-verifiable-units.md).
## Playbooks
- prototype: Disposable demo.
<skills>
<available_skills dir="/skills">
- tdd: Write a failing check first.
</available_skills>
</skills>"""

SKILL = "~/.pi/agent/skills/tdd/SKILL.md"
BODY = "Start by making one assertion fail."
LEAF = "Build a throwaway HTML file."


def start(ident, name, **args):
    return {
        "type": "tool_execution_start",
        "toolCallId": ident,
        "toolName": name,
        "args": args,
        "parentToolCallId": ident.partition("/")[0] if "/" in ident else None,
    }


def end(ident, name, content, failed=False, status=0):
    return {
        "type": "tool_execution_end",
        "toolCallId": ident,
        "toolName": name,
        "isError": failed,
        "result": {
            "content": [{"type": "text", "text": content}],
            "structuredContent": {"exit_code": status},
        },
    }


class Observation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        agent = home / ".pi/agent"
        folder = agent / "skills"
        folder.mkdir(parents=True)
        skill = home / ".pi/docs/pstack/skills/tdd"
        skill.mkdir(parents=True)
        (skill / "SKILL.md").write_text(
            "---\ndescription: Visible on request one.\n---\n" + BODY
        )
        (folder / "tdd").symlink_to(skill)
        playbooks = agent / "pstack/playbooks"
        playbooks.mkdir(parents=True)
        (playbooks / "prototype.md").write_text(LEAF)
        self.guides = Guides(home, home / "parcel")

    def replay(self, *events):
        run = {"calls": [], "reads": set(), "events": [], "requests": [], "replies": []}
        observe(
            run,
            [
                start("early", "read", path=SKILL),
                {"type": "message_end", "message": {"role": "user", "content": SKILL}},
                end("early", "read", BODY),
                *events,
                {
                    "type": "message_end",
                    "message": {"role": "assistant", "content": SKILL},
                },
            ],
            self.guides,
            2,
        )
        return run

    def test_nested_calls_start_in_order_and_end_independently(self):
        run = self.replay(
            start("c", "codemode", code="..."),
            start("c/1", "read", path=SKILL),
            start(
                "c/2", "bash", command="cat ~/.pi/agent/pstack/playbooks/prototype.md"
            ),
            end("c/2", "bash", LEAF),
            end("c/1", "read", BODY),
            end("c", "codemode", "failed later", failed=True),
        )
        self.assertEqual(run["reads"], {"skill:tdd", "playbook:prototype"})
        self.assertEqual(
            [(c["name"], c["nested"], c["turn"]) for c in run["calls"]],
            [("codemode", False, 2), ("read", True, 2), ("bash", True, 2)],
        )
        self.assertTrue(run["calls"][0]["error"])

    def test_unpaired_wrong_file_and_failed_calls_never_count(self):
        run = self.replay(
            start("a", "read", path=SKILL),
            end("b", "read", BODY),
            start("b", "read", path=SKILL),
            end("b", "read", BODY, failed=True),
            start("c", "read", path=SKILL.replace("SKILL", "NOTES")),
            end("c", "read", BODY),
            start("d", "bash", command="cat " + SKILL),
            end("d", "bash", BODY, status=1),
        )
        self.assertFalse(run["reads"])
        self.assertFalse(run["calls"][0]["paired"])

    def test_shell_requires_body_output(self):
        for command, output in [
            ("cat " + SKILL, "description: Visible on request one."),
            ("echo " + SKILL, SKILL),
            ("wc " + SKILL, BODY),
            ("stat " + SKILL, BODY),
            ("ls " + SKILL, BODY),
            ("find " + SKILL, BODY),
            ("echo " + BODY, BODY),
        ]:
            run = self.replay(
                start("r", "bash", command=command), end("r", "bash", output)
            )
            self.assertFalse(run["reads"], command)

    def test_parse_only_role_scoped_catalogs(self):
        for payload in [
            {
                "system": [{"type": "text", "text": HEAD}],
                "messages": [{"role": "user", "content": SKILL}],
            },
            {
                "input": [
                    {"role": "developer", "tools": []},
                    {"role": "developer", "content": HEAD},
                    {
                        "role": "user",
                        "content": [{"type": "input_text", "text": SKILL}],
                    },
                ]
            },
        ]:
            self.assertEqual(wire(payload), (HEAD, SKILL))
        self.assertEqual(
            offers(HEAD),
            {
                "skill:tdd",
                "playbook:prototype",
                "principle:attack-the-premise",
                "principle:sequence-verifiable-units",
            },
        )

    def test_reused_slot_checks_are_independent(self):
        pairs = {"tdd": ("A", "B")}
        case = {"need": [], "ban": []}
        run = {"head": "", "reads": {"skill:tdd"}}
        self.assertEqual(routing("A", case, pairs, run), ["not offered: skill:tdd"])
        run["head"] = HEAD
        self.assertEqual(routing("A", case, pairs, run), [])
        self.assertEqual(routing("B", case, pairs, run), ["forbidden read: skill:tdd"])
        self.assertEqual(
            routing("C", {**case, "only": []}, pairs, run),
            ["forbidden read: skill:tdd"],
        )
