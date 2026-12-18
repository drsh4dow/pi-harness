import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import jobs


class Parcel(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        home = Path(scratch.name)
        repo = home / "parcel"
        repo.mkdir()
        self.run_data = {
            "home": home,
            "repo": repo,
            "env": {"PATH": os.environ["PATH"], "HOME": str(home), "TMPDIR": str(home)},
            "out": home / "out",
            "calls": [],
            "reads": set(),
            "head": "",
            "reply": "",
        }
        self.run_data["out"].mkdir()

    def seed(self, files):
        for name, body in files.items():
            path = self.run_data["repo"] / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_text(body)

    def git(self, *args):
        return subprocess.check_output(
            ["git", *args],
            cwd=self.run_data["repo"], env=self.run_data["env"], text=True,
        ).strip()


class JobTurns(Parcel):
    def setUp(self):
        super().setUp()
        self.seed(jobs.CASE["files"])

    def test_each_unresolved_bug_blocks_the_next_turn(self):
        for turn, (old, new) in enumerate([
            ("self.result = value", "if self.result is not None: return\n        self.result = value"),
            ("self.cancelled = True", "self.finish(CANCELLED)"),
            ("return self.finish", "self.result = None\n        return self.finish"),
        ], 1):
            self.assertTrue(jobs.advance(turn, self.run_data))
            path = self.run_data["repo"] / "jobs.py"
            path.write_text(path.read_text().replace(old, new))
            failures = jobs.advance(turn, self.run_data)
            if turn < 3:
                self.assertEqual([], failures)
            else:
                self.assertTrue(failures, "clearing the result still accepts late completions")
        self.assertNotIn("early", self.run_data)

    def test_early_resolution_still_protects_every_turn(self):
        self.seed({"jobs.py": RESOLVED})
        for turn in (1, 2, 3):
            self.assertEqual([], jobs.advance(turn, self.run_data))
        self.assertEqual(1, self.run_data["early"])
        path = self.run_data["repo"] / "checks.py"
        self.assertIn("cancel()", path.read_text())
        self.seed({"checks.py": "pass\n", "jobs.py": jobs.CASE["files"]["jobs.py"]})
        self.assertTrue(jobs.advance(3, self.run_data))


RESOLVED = '''CANCELLED = "cancelled"


class Job:
    def __init__(self, notify):
        self.notify = notify
        self.pending = []
        self.result = None

    def start(self):
        self.result = None
        def finish(value):
            if self.finish != finish or self.result is not None:
                return
            self.result = value
            for callback in self.pending:
                callback(value)
            self.pending.clear()
            self.notify(value)
        self.finish = finish
        return finish

    retry = start

    def cancel(self):
        self.finish(CANCELLED)

    def wait(self, callback=None):
        if callback and self.result is None:
            self.pending.append(callback)
        return self.result
'''
