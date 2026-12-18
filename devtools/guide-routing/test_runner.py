import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


class Runner(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / "evidence"
        agent = self.root / ".pi/agent"
        (agent / "bin").mkdir(parents=True)
        (agent / "bin/pi").touch()
        self.secret = "not-a-real-credential"
        self.auth = agent / "auth.json"
        self.auth.write_text(
            json.dumps(
                {
                    "openai-codex": {"type": "oauth", "access": self.secret},
                    "other": {"type": "api_key", "key": "not needed"},
                }
            )
        )
        self.enterContext(
            patch.dict(
                os.environ,
                HOME=tmp.name,
                HC_TERMINAL_ID="outer",
                PI_OWNED_WORK_ROLE="root",
                XDG_RUNTIME_DIR="/outer",
            )
        )
        c3 = {"prompt": ["One", "Two", "Three"], "files": {}, "need": [], "ban": []}
        x = {"prompt": "Ready?", "files": {"a": "original"}, "need": [], "ban": []}
        self.starters = SimpleNamespace(CASES={"C3": c3})
        self.pairs = SimpleNamespace(CASES={"X": x}, PAIRS={"dunst": ("X", "Y")})
        self.parity = SimpleNamespace()
        self.enterContext(
            patch.dict(
                sys.modules,
                starters=self.starters,
                pairs=self.pairs,
                parity=self.parity,
            )
        )
        sys.modules.pop("run", None)
        import run

        self.runner = run
        self.launch = self.enterContext(
            patch.object(run, "launch", side_effect=self.respond)
        )
        self.homes = []

    def respond(self, run, prompt, timeout, **options):
        self.homes.append(run["home"])
        run["requests"].append({"input": [{"role": "user", "content": prompt}]})
        assistant = {
            "role": "assistant",
            "content": self.secret,
            "model": "gpt-6.3-astra",
            "stopReason": "aborted" if options["abort"] else "stop",
        }
        return (
            0,
            [
                {"type": "message_end", "message": {"role": "user"}},
                {"type": "message_end", "message": assistant},
            ],
            self.secret,
        )

    def test_seed_and_evidence_are_private_and_application_runs_even_on_miss(self):
        def check(slot, run):
            env, home = run["env"], run["home"]
            self.assertEqual(env["HOME"], str(home))
            self.assertLessEqual(len(env["HOME"]), 19)
            self.assertEqual(env["XDG_RUNTIME_DIR"], str(home / "run"))
            self.assertNotIn("HC_TERMINAL_ID", env)
            self.assertNotIn("PI_OWNED_WORK_ROLE", env)
            self.assertFalse((home / ".pi/agent/bin/agy-hook").is_symlink())
            auth = home / ".pi/agent/auth.json"
            self.assertEqual(list(json.loads(auth.read_text())), ["openai-codex"])
            auth.write_text("{}")
            (run["repo"] / "a").write_text("new")
            return ["Inspect: detail"]

        self.pairs.check = check
        failures = self.runner.execute("X", "astra", self.out)
        self.assertEqual(
            failures,
            ["not offered: skill:dunst", "not read: skill:dunst", "Inspect: detail"],
        )
        self.assertIn(self.secret, self.auth.read_text())
        evidence = (self.out / "evidence.json").read_text()
        self.assertNotIn(self.secret, evidence)
        self.assertIn("+new", json.loads(evidence)["changes"]["diff"])
        self.assertFalse(self.homes[0].exists())

    def test_c3_stops_on_regression_in_one_persistent_home(self):
        self.starters.advance = lambda turn, run: ["red"] if turn == 2 else []
        self.starters.check = lambda slot, run: []
        self.assertEqual(self.runner.execute("C3", "astra", self.out), ["red"])
        self.assertEqual(len(set(self.homes)), 1)
        self.assertEqual(self.launch.call_count, 2)
        self.assertTrue(self.launch.call_args.kwargs["persistent"])
        self.assertEqual(self.launch.call_args.args[2], 180)

    def test_worker_staged_before_setup_and_abort_skips_outcomes(self):
        def setup(run):
            path = Path(run["env"]["PI_OWNED_WORK_BRIEF"])
            self.assertFalse(json.loads(path.read_text())["readOnly"])
            self.assertNotIn(
                self.secret, (run["home"] / ".pi/agent/auth.json").read_text()
            )

        failures = self.runner.execute(
            "X",
            "astra",
            self.out,
            worker=True,
            persistent=True,
            abort=True,
            setup=setup,
            inspect=lambda run: [run["user"]],
        )
        self.assertEqual(failures, ["Ready?"])

    def test_cli_refuses_existing_output_or_barred_seed_before_invocation(self):
        with patch.object(
            sys, "argv", ["run.py", "--model", "astra", "--out", str(self.out), "X"]
        ):
            self.out.mkdir()
            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                self.runner.main()
            self.out.rmdir()
            self.pairs.CASES["X"]["files"]["test.md"] = ""
            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                self.runner.main()
            self.assertFalse(self.out.exists())
        self.launch.assert_not_called()

    def test_interrupted_turn_takes_priority_over_missing_outcomes(self):
        self.assertEqual(
            self.runner.verdict(["A1: interrupted turn 1: exit 0, stop error", "A1: missing ACP"]),
            "interrupted",
        )
        self.assertEqual(self.runner.verdict(["not read: skill:dunst"]), "failed")

    def test_cli_reports_open_judgment_instead_of_passing(self):
        self.parity.parity = lambda slot, out, execute: ["Inspect: verify answer"]
        with patch.object(
            sys, "argv", ["run.py", "--model", "neon", "--out", str(self.out), "P3"]
        ):
            with redirect_stdout(io.StringIO()) as output:
                self.assertEqual(self.runner.main(), 1)
            self.assertIn("0/1 passed/attempted", output.getvalue())
            self.assertIn("P3 inspect", output.getvalue())
