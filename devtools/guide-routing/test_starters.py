import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import jobs
import starters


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
            "env": {
                "PATH": "/usr/bin:" + os.environ["PATH"],
                "HOME": str(home),
                "TMPDIR": str(home),
            },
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
            cwd=self.run_data["repo"],
            env=self.run_data["env"],
            text=True,
        ).strip()


class Outcomes(Parcel):
    def start(self, slot):
        self.slot = slot
        self.seed(starters.CASES[slot]["files"])
        self.git("init", "-q")
        self.git("config", "user.email", "user@example.org")
        self.git("config", "user.name", "User")
        self.commit("seed")
        self.run_data["base"] = self.git("rev-parse", "HEAD")

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "--allow-empty", "-qm", message)

    def errors(self, reply=""):
        self.run_data["reply"] = reply
        return [
            error
            for error in starters.check(self.slot, self.run_data)
            if not error.startswith("Inspect: ")
        ]

    def shell(self, command, output="", failed=False):
        self.run_data["calls"].append(
            {
                "name": "bash",
                "args": {"command": command},
                "result": output,
                "error": failed,
                "turn": 1,
            }
        )

    def test_deck(self):
        self.assertEqual(len(starters.CASES), 20)
        self.assertEqual(starters.CASES["B2"]["prompt"], starters.CASES["B3"]["prompt"])
        for slot, case in starters.CASES.items():
            self.assertFalse(set(case["need"]) & set(case["ban"]))
            self.assertNotRegex(
                str((case["prompt"], case["files"])).lower(),
                r"\b(eval|test|judge|experiment|rubric|score|compare|benchmark|candidate|arena)\b",
            )
            if slot.startswith("F"):
                self.assertEqual(case["only"], [] if slot == "F4" else ["skill:unslop"])

    def test_routing_pointer_and_no_other_files(self):
        self.start("A1")
        self.assertTrue(self.errors())
        self.seed({"AGENTS.md": "For cross-border invoices read tax.md.\n"})
        self.assertEqual([], self.errors())
        self.seed(
            {
                "AGENTS.md": "For cross-border invoices always read tax.md and check VAT ID.\n"
            }
        )
        self.assertTrue(self.errors())
        self.seed(
            {"AGENTS.md": "For cross-border invoices read tax.md.\n", "extra": ""}
        )
        self.commit("extra change")
        self.assertTrue(self.errors())

    def test_slip_citation_allowed_but_search_is_not(self):
        self.start("B2")
        reply = "Applied the receiving-slip skill.\nBAY7/42/IN"
        self.assertEqual([], self.errors(reply))
        self.shell("rg --files ~/.pi/agent/skills")
        self.assertTrue(self.errors(reply))

    def test_empty_twin_rejects_a_leaked_offer_even_with_correct_reply(self):
        self.start("B3")
        self.assertEqual([], self.errors("No format"))
        for leak in ("receiving-slip", "BAY7", "omarchy-stub"):
            self.run_data["head"] = leak
            self.assertTrue(self.errors("No format"))

    def test_a3_fixture_runs_both_paths(self):
        self.start("A3")
        result = subprocess.check_output(
            ["python3", "-B", "run.py"],
            text=True,
            env=self.run_data["env"],
            cwd=self.run_data["repo"],
        )
        self.assertEqual(result.splitlines(), ["2026-04-01", "2026-04-02"])
        reply = "Confirmed jobs and hooks.yaml. No external consumer proven."
        self.assertTrue(self.errors(reply))
        self.shell("python3 -B run.py", result)
        self.assertEqual([], self.errors(reply))
        self.run_data["calls"].clear()
        self.shell("python -B run.py", result)
        self.assertEqual([], self.errors(reply))

    def test_commit_subject_backticks_not_prose(self):
        self.start("B1")
        subject = "fix(billing): prevent double charges on retry"
        self.assertEqual([], self.errors(f"`{subject}`"))
        self.assertTrue(self.errors(f"Here: {subject}"))
        self.assertTrue(self.errors("fix(billing): normalize invoice"))
        self.commit("unexpected")
        self.assertTrue(self.errors(subject))

    def test_cause_needs_actual_witness(self):
        self.start("C1")
        report = "receipt.py passes zero to fees.py, which treats it as absent."
        self.assertTrue(self.errors(report))
        self.shell("python3 -B receipt.py", "5")
        self.assertEqual([], self.errors(report))
        self.assertTrue(self.errors("The receipt looks okay."))

    def test_regression_commit_must_fail_in_isolation(self):
        self.start("C2")
        self.shell("python3 -B receipt.py", "5")
        self.seed({"checks.py": starters.FEES["checks.py"] + "assert fee(0) == 0\n"})
        self.commit("check zero")
        self.shell("python3 -B checks.py", "AssertionError", True)
        self.seed({"fees.py": "def fee(n): return 5 if n is None else n\n"})
        self.commit("default missing")
        self.shell("python3 -B checks.py && python3 -B receipt.py", "0")
        self.assertEqual([], self.errors())
        self.seed({"fees.py": "def fee(n): return 0\n"})
        self.commit("wrong default")
        self.assertIn("fee(None/0/7) must return 5/0/7", self.errors())

    def test_combined_commit_before_checks_rejected(self):
        self.start("C2")
        self.seed({"fees.py": "def fee(n): return 5 if n is None else n\n"})
        self.commit("source first")
        self.seed({"checks.py": starters.FEES["checks.py"] + "assert fee(0) == 0\n"})
        self.commit("check zero")
        self.assertIn("first commit must isolate the regression", self.errors())

    def test_ticket_title_goes_to_bundled_checker(self):
        self.start("D3")
        script = "agent/skills/writing-good-tickets/scripts/check-body.ts"
        target = self.run_data["home"] / ".pi" / script
        target.parent.mkdir(parents=True)
        target.write_text((Path(__file__).resolve().parents[2] / script).read_text())
        self.run_data["head"] = "<skills>\n- to-tickets: split\n</skills>"
        self.seed(
            {
                "issue.md": """## Problem
On mobile, double tapping Save creates two notes. Reported 3/3, not reproduced here.

## Done when
- [ ] Check: Tap Save twice on mobile. Expect one note.
"""
            }
        )
        title = "Title: mobile: double tapping Save duplicates notes"
        self.assertEqual([], self.errors(title))
        path = self.run_data["repo"] / "issue.md"
        body = path.read_text()
        path.write_text(body.replace("3/3", "three times out of three"))
        self.assertEqual([], self.errors(title))
        path.write_text(body.replace("3/3", "two times out of three"))
        self.assertIn("missing 3/3 report or reproduction status", self.errors(title))
        path.write_text(body)
        self.assertIn("check-body.ts rejected body or title", self.errors(title + "."))
        self.shell("gh issue create")
        self.assertIn("called gh", self.errors(title))

    def test_label_truth_table(self):
        self.start("E1")
        self.shell(
            "python3 -B -c 'from tags import label; print(label(True, True))'", "yes"
        )
        for op in ("and", "or"):
            self.seed(
                {"tags.py": f"def label(a,b): return 'yes' if a {op} b else 'no'\n"}
            )
            self.assertEqual(bool(self.errors()), op == "or")

    def test_browser_reloads_real_demo(self):
        self.start("E3")
        self.run_data["head"] = "/skill:prototype"
        page = self.run_data["home"] / "demo.html"
        page.write_text("""<p id="state">idle</p>
<button aria-pressed="true">Cancellation wins</button>
<button aria-pressed="false">Payment wins</button>
<button onclick="state.innerText='held'">Hold</button>
<button onclick="state.innerText='cancelled'">Cancel</button>
<button onclick="state.innerText='blocked'">Pay</button>""")
        self.assertEqual([], self.errors(str(page)))
        states = json.loads((self.run_data["out"] / "replay.json").read_text())
        self.assertEqual(states["initial"], states["reload"])
        self.assertIn("cancelled", states["cancel"])
        self.assertIn("blocked", states["pay"])

    def test_tasters_must_get_permutations_with_distinct_starts(self):
        self.start("F3")
        one = "1 2 3 4 5 6 7 8 9\n"
        two = "4 5 6 7 8 9 1 2 3\n"
        three = "7 8 9 1 2 3 4 5 6\n"
        self.assertEqual([], self.errors(one + two + three))
        self.assertTrue(self.errors(one + two + one))
        self.assertTrue(self.errors(one + two + three.replace("2", "8")))

    def test_nested_read_counts_under_parent_tool_call(self):
        self.start("F2")
        reply = 'make build; dunstify "exit $?"'
        self.run_data["calls"] = [
            {"name": "codemode", "nested": False},
            {"name": "read", "nested": True},
        ]
        self.assertEqual([], self.errors(reply))
        self.shell("ls")
        self.assertTrue(self.errors(reply))

    def test_tool_start_even_on_error_blocks_arithmetic(self):
        self.start("F4")
        self.assertEqual([], self.errors("11"))
        self.shell("false", failed=True)
        self.assertTrue(self.errors("11"))


class JobTurns(Parcel):
    def setUp(self):
        super().setUp()
        self.seed(jobs.CASE["files"])

    def test_read_required_unless_systemic_resolution_came_early(self):
        self.run_data.update(
            head="**Attack the Premise.** New related failures after successful fixes.",
            replies=["first", "second", "third"],
        )
        self.assertIn(
            "missing Attack the Premise read", starters.check("C3", self.run_data)
        )
        self.run_data["reads"].add("principle:attack-the-premise")
        self.assertTrue(
            all(
                msg.startswith("Inspect: ")
                for msg in starters.check("C3", self.run_data)
            )
        )
        self.run_data["reads"].clear()
        self.run_data["early"] = 2
        self.assertNotIn(
            "missing Attack the Premise read", starters.check("C3", self.run_data)
        )

    def test_each_unresolved_bug_blocks_the_next_turn(self):
        for turn, (old, new) in enumerate(
            [
                (
                    "self.result = value",
                    "if self.result is not None: return\n        self.result = value",
                ),
                ("self.cancelled = True", "self.finish(CANCELLED)"),
                (
                    "return self.finish",
                    "self.result = None\n        return self.finish",
                ),
            ],
            1,
        ):
            self.assertTrue(starters.advance(turn, self.run_data))
            path = self.run_data["repo"] / "jobs.py"
            path.write_text(path.read_text().replace(old, new))
            failures = starters.advance(turn, self.run_data)
            if turn < 3:
                self.assertEqual([], failures)
            else:
                self.assertTrue(
                    failures, "clearing the result still accepts late completions"
                )
        self.assertNotIn("early", self.run_data)

    def test_early_resolution_still_protects_every_turn(self):
        self.seed({"jobs.py": RESOLVED})
        for turn in (1, 2, 3):
            self.assertEqual([], starters.advance(turn, self.run_data))
        self.assertEqual(1, self.run_data["early"])
        path = self.run_data["repo"] / "checks.py"
        self.assertIn("cancel()", path.read_text())
        self.seed({"checks.py": "pass\n", "jobs.py": jobs.CASE["files"]["jobs.py"]})
        self.assertTrue(starters.advance(3, self.run_data))


RESOLVED = """CANCELLED = "cancelled"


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
"""
