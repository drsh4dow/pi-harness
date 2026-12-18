import copy
import json
import tempfile
import unittest
from pathlib import Path

from acp import calls_from, check_labels, configure, conversation
from parity import parity, projection, verify_receipt


class Parity(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.out = Path(self.scratch.name)
        self.sections = {"preamble": "Start", "skills": "<skills>\nindex\n</skills>"}
        self.text = "\n\n".join(self.sections.values())
        self.request = {
            "input": [{"role": "developer", "content": self.text}],
            "tools": [{"name": "read", "parameters": {"limit": 1}}],
        }
        system = {"type": "message", "message": {"role": "system", "sections": self.sections}}
        self.run_data = {
            "out": self.out,
            "sessions": [system],
            "requests": [self.request, copy.deepcopy(self.request)],
            "replies": ["11", "13"],
        }

    def p2(self):
        def execute(slot, model, out, **options):
            self.assertEqual(model, "astra")
            self.assertTrue(options["persistent"])
            users = [{"type": "message", "message": {"role": "user"}}] * (2 if slot == "F4" else 1)
            return options["inspect"](dict(self.run_data, sessions=self.run_data["sessions"] + users))

        return parity("P2", self.out, execute)

    def test_transcript_vs_provider_blocks(self):
        self.run_data["requests"] = [self.request]
        self.assertEqual(projection(self.run_data, "astra"), self.sections)
        self.run_data["requests"] = [{"system": [
            {"text": "You are Claude Code, Anthropic's official CLI for Claude."},
            {"text": self.text},
        ]}]
        self.assertEqual(projection(self.run_data, "opus"), self.sections)
        self.run_data["requests"][0]["system"][0]["text"] += "!"
        with self.assertRaisesRegex(ValueError, "transcript"):
            projection(self.run_data, "opus")

    def test_receipt_is_correlated_private_and_key_only(self):
        path = self.out / "receipt"
        path.touch(mode=0o600)
        ids = {"launchId": "one", "piSessionId": "two", "startedAt": "now"}
        valid = dict(ids, role="worker", version=1, keys=["skill:why"])
        path.write_text(json.dumps(valid))
        verify_receipt(path, ids, "worker", {"skill:why"})
        for patch in ({"keys": []}, {"launchId": "other"}, {"body": "private"}):
            path.write_text(json.dumps(valid | patch))
            with self.assertRaises(ValueError):
                verify_receipt(path, ids, "worker", {"skill:why"})
        path.write_text(json.dumps(valid))
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            verify_receipt(path, ids, "worker", {"skill:why"})

    def test_schema_drift_without_changing_text(self):
        self.request["input"].append({"role": "user", "content": "irrelevant"})
        self.assertEqual(self.p2(), [])
        self.request["tools"][0]["parameters"]["limit"] = "1"
        self.assertTrue(self.p2())

    def test_developer_drift_and_duplicate_entries(self):
        self.request["input"][0]["content"] += " "
        self.assertTrue(self.p2())
        self.request["input"][0]["content"] = self.text
        self.run_data["sessions"] *= 2
        self.assertTrue(self.p2())

    def test_no_vacuous_pass(self):
        self.run_data["requests"].pop()
        self.assertTrue(self.p2())
        self.run_data["requests"] = [{}, {}]
        self.assertTrue(self.p2())

    def test_scratch_acp(self):
        home = self.out
        env = {"XDG_CACHE_HOME": str(home / "cache")}
        hook = home / ".pi/agent/bin/agy-hook"
        hook.parent.mkdir(parents=True)
        hook.write_text("original")
        configure({"home": home, "env": env})
        self.assertEqual(hook.with_name("original-hook").read_text(), "original")
        config = home / "cache/pi-agent/agy/gemini/config/config.json"
        self.assertEqual(json.loads(config.read_bytes()), {"plugins": {"pi-harness": {"enabled": True}}})
        path = home / "frames/call.start"
        start = dict(conversationId="one", hookEventName="SessionStart",
                     transcriptPath=str(home / "../transcript_full.jsonl"))
        path.write_text(json.dumps(start))
        with self.assertRaisesRegex(ValueError, "outside"):
            conversation(home)

    def test_pair_only_completed_reads(self):
        read = {"name": "read_file", "args": {"Path": "/x/SKILL.md"}}
        shell = {"name": "run_command", "args": {"CommandLine": "cat /x/SKILL.md"}}
        rows = [
            {"type": "USER_INPUT"},
            {"type": "PLANNER_RESPONSE", "step_index": 2, "tool_calls": [read, shell]},
            {"type": "PLANNER_RESPONSE", "step_index": 5, "tool_calls": [read]},
        ]
        posts = [
            dict(stepIdx=3, toolCall=dict(read, id="a"), result="1: Marker", error=""),
            dict(stepIdx=4, toolCall=dict(shell, id="b"), result="Command exited with code 1."),
            dict(stepIdx=6, toolCall=dict(read, id="c"), error="ENOENT"),
        ]
        calls = list(calls_from(rows, posts.copy()))
        self.assertEqual([c["error"] for c in calls], [False, True, True])
        self.assertEqual(calls[0]["result"], "Marker")
        self.assertFalse(list(calls_from(rows, posts[:2]))[2]["paired"])

    def test_context_label_is_not_inferred_from_read(self):
        label = {"loaded": [{"kind": "skill", "name": "writing-for-agents"}]}
        self.assertEqual(check_labels("A1", [label]), [])
        self.assertTrue(check_labels("F2", [label]))
        self.assertTrue(check_labels("A1", []))
        self.assertEqual(check_labels("F2", []), [])
