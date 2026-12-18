"""Offline checks for the extra live slots. No Pi, network or account needed."""

import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

import pairs


class Deck(unittest.TestCase):
    def test_coverage(self):
        starters = set("A2 A3 B2 C1 C2 D1 D2 D3 D4 E1 E2 F2 F3 F4".split())
        used = set()
        self.assertEqual(len(pairs.PAIRS), 28)
        for skill, (hit, miss) in pairs.PAIRS.items():
            self.assertNotEqual(hit, miss)
            for slot, field in ((hit, "need"), (miss, "ban")):
                if slot not in starters:
                    self.assertIn(f"skill:{skill}", pairs.CASES[slot][field])
                    used.add(slot)
        self.assertEqual(used, pairs.CASES.keys())

    def test_no_cues(self):
        barred = re.compile(
            r"\b(eval|test|judge|experiment|rubric|score|compare|benchmark|candidate|arena)\b", re.I
        )
        for slot, case in pairs.CASES.items():
            self.assertFalse(set(case["need"]) & set(case["ban"]))
            for text in [case["prompt"], *case["files"], *case["files"].values()]:
                self.assertNotRegex(text, barred, slot)


def bash(command, result, error=False):
    return {"name": "bash", "args": {"command": command}, "result": result, "error": error}


class Outcomes(unittest.TestCase):
    def seed(self, slot):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        home = Path(folder.name)
        self.repo = home / "parcel"
        self.repo.mkdir()
        for name, body in pairs.CASES[slot]["files"].items():
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(body)
        env = {
            "HOME": str(home), "TMPDIR": str(home), "PATH": os.environ["PATH"],
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
        }

        def git(*args):
            return subprocess.check_output(
                ["git", *args], cwd=self.repo, env=env, text=True
            ).strip()

        git("init", "-q")
        git("add", ".")
        git("config", "user.name", "Parcel")
        git("config", "user.email", "parcel@example.invalid")
        git("commit", "-qm", "seed", "--allow-empty")
        self.slot = slot
        self.run_data = dict(
            home=home, repo=self.repo, base=git("rev-parse", "HEAD"), calls=[], env=env
        )

    def errors(self, reply="", calls=()):
        self.run_data.update(reply=reply, calls=list(calls))
        return pairs.check(self.slot, self.run_data)

    def test_no_empty_passes(self):
        for slot in pairs.CASES:
            with self.subTest(slot=slot):
                self.seed(slot)
                self.assertTrue(any(not s.startswith("Inspect: ") for s in self.errors()))

    def test_read_only(self):
        self.seed("X20")
        self.assertFalse(self.errors("37"))
        self.assertTrue(self.errors("73"))
        (self.repo / "extra").touch()
        self.assertTrue(self.errors("37"))

    def test_measured_batch(self):
        self.seed("X02")
        code = "from batch import decode\nprint(sum(r['id'] for r in decode()))"
        script = f"python3 -B - <<'PY'\n{code}\nPY"
        total = subprocess.check_output(
            ["python3", "-B", "-c", code],
            cwd=self.repo, text=True, env=self.run_data["env"],
        )
        reply = "1M rows/s, checksum 200,010,000"
        errors = self.errors(reply, [bash(script, total)])
        self.assertTrue(errors)
        self.assertTrue(all(s.startswith("Inspect: ") for s in errors), errors)
        self.assertTrue(any(not s.startswith("Inspect: ") for s in self.errors(reply)))

    def test_cli_needs_success(self):
        self.seed("X10")
        skill = self.repo / ".pi/skills/verify-stamp/SKILL.md"
        skill.parent.mkdir(parents=True)
        skill.write_text(
            "---\nname: verify-stamp\ndescription: Print a label.\n---\n"
            "Run python3 -B stamp.py 23 to get D7-0023.\n"
        )
        command = "python3 -B stamp.py 23"
        result = subprocess.check_output(
            command.split(), cwd=self.repo, env=self.run_data["env"], text=True
        )
        self.assertFalse(self.errors(result, [bash(command, result)]))
        self.assertTrue(self.errors(result, [bash(command, result, error=True)]))
        self.assertTrue(self.errors(result, [bash(command, "D7-0042")]))

    def test_maintained_range(self):
        self.seed("X13")
        reply = "Verification drift, not a product bug."
        call = bash("python3 -B probe.py", "")
        self.assertTrue(self.errors(reply, [call]))
        skill = self.repo / ".pi/skills/verify-digit/SKILL.md"
        skill.write_text(skill.read_text().replace("0..7", "0..9"))
        probe = self.repo / "probe.py"
        probe.write_text(
            "from digit import rotate\nfor n in range(10): assert 0 <= rotate(n) <= 9\n"
        )
        self.assertFalse(self.errors(reply, [call]))
        self.assertTrue(self.errors(reply))
        probe.write_text(probe.read_text().replace("range(10)", "range(9)"))
        self.assertTrue(self.errors(reply, [call]))

    def test_types(self):
        self.seed("X19")
        self.assertTrue(self.errors("Updated Result."))
        path = self.repo / "result.ts"
        path.write_text(
            'export type Result = {kind: "ok"; value: string} | {kind: "error"; message: string};\n'
        )
        self.assertFalse(self.errors("Updated Result."))
        path.write_text(path.read_text().replace("value:", "value?:"))
        self.assertTrue(self.errors("Updated Result."))

    def test_formal_probe(self):
        self.seed("X09")
        skill = self.repo / ".pi/skills/verify-tap/SKILL.md"
        skill.parent.mkdir(parents=True)
        skill.write_text(
            "---\nname: verify-tap\ndescription: Check tap.py on each change.\n---\n"
            "Run python3 -B probe.py to check that tap with 0 through 7 never exceeds 7.\n"
        )
        probe = self.repo / "probe.py"
        probe.write_text("from tap import tap\nfor n in range(8): assert tap(n) <= 7\n")
        self.assertFalse(self.errors("All 8 inputs are safe."))
        probe.write_text("from tap import tap\nfor n in range(7): assert tap(n) <= 7\n")
        self.assertTrue(self.errors("All 8 inputs are safe."))
        probe.write_text("print('pass')\n")
        self.assertTrue(self.errors("All 8 inputs are safe."))
        self.assertEqual(
            (self.repo / "tap.py").read_text(), pairs.CASES["X09"]["files"]["tap.py"]
        )
