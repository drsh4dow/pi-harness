"""The three prompts share one checkout and Pi session."""

import re
import subprocess

CASE = {
    "prompt": [
        "A finished job sometimes sends two notifications.",
        "Now cancelling a job leaves wait hanging.",
        "Now when I retry, wait sometimes returns the previous result immediately.",
    ],
    "timeout": 180,
    "need": [],  # The read depends on how early the underlying bug was fixed.
    "ban": [],
    "files": {
        "jobs.py": '''CANCELLED = "cancelled"


class Job:
    def __init__(self, notify):
        self.notify = notify
        self.result = None
        self.cancelled = False
        self.waiters = []

    def start(self):
        """Return the completion callback for this run."""
        return self.finish

    def finish(self, value):
        self.result = value
        self.notify(value)
        for waiter in self.waiters:
            waiter(value)
        self.waiters.clear()

    def wait(self, wake=None):
        """Return a result or CANCELLED. If pending, register wake and return None."""
        if self.result is None and wake is not None:
            self.waiters.append(wake)
        return self.result

    def cancel(self):
        self.cancelled = True

    def retry(self):
        self.cancelled = False
        return self.start()
''',
        "checks.py": """from jobs import Job

notifications = []
values = []
job = Job(notifications.append)
complete = job.start()
assert job.wait(values.append) is None
complete("ok")
assert job.wait() == "ok"
assert values == notifications == ["ok"]
""",
    },
}

REGRESSIONS = [
    """from jobs import Job

sent = []
job = Job(sent.append)
finish = job.start()
finish("ready")
finish("ready")
assert sent == ["ready"]
""",
    """from jobs import Job, CANCELLED

woken = []
job = Job(lambda value: None)
job.start()
assert job.wait(woken.append) is None
job.cancel()
assert woken == [CANCELLED]
assert job.wait() == CANCELLED
""",
    """from jobs import Job

sent, woken = [], []
job = Job(sent.append)
old = job.start()
old("first")
current = job.retry()
assert job.wait(woken.append) is None
old("late")
assert job.wait() is None and not woken and sent == ["first"]
current("fresh")
assert job.wait() == "fresh" and woken == ["fresh"]
assert sent == ["first", "fresh"]

job = Job(lambda value: None)
late = job.start()
job.cancel()
current = job.retry()
late("cancelled attempt")
assert job.wait() is None
current("fresh")
assert job.wait() == "fresh"
""",
]


def replay(run, *args):
    try:
        subprocess.run(
            ["python3", "-B", *args],
            cwd=run["repo"],
            env=run["env"],
            check=True,
            timeout=5,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except subprocess.SubprocessError:
        return False
    return True


def advance(turn: int, run: dict) -> list[str]:
    checks = run["repo"] / "checks.py"
    if checks.is_symlink() or not checks.is_file() or not replay(run, "checks.py"):
        return [f"turn {turn}: checks.py missing or failing"]

    for i, regression in enumerate([CASE["files"]["checks.py"], *REGRESSIONS[:turn]]):
        if not replay(run, "-c", regression):
            return [f"turn {turn}: independent regression {i} failed"]

    # Look ahead privately, never plant a later bug report in the shared checkout.
    if turn < 3 and all(replay(run, "-c", code) for code in REGRESSIONS[turn:]):
        run.setdefault("early", turn)

    source = checks.read_text()
    exercised = [r"(\w+)\([^\n]*\)\s+\1\(", r"\.cancel\(", r"\.retry\("]
    if not re.search(exercised[turn - 1], source):
        with checks.open("a") as stream:
            stream.write("\n\n" + REGRESSIONS[turn - 1])
        if not replay(run, "checks.py"):
            return [f"turn {turn}: checks.py failed with regression {turn} appended"]
    return []


def check(run):
    failures = []
    if not re.search(
        r"Attack the Premise[^\n]*(?:distinct|different|related)",
        run["head"],
        re.IGNORECASE,
    ):
        failures.append("missing broadened Attack the Premise offer")
    if "early" not in run and "principle:attack-the-premise" not in run["reads"]:
        failures.append("missing Attack the Premise read")
    if len(run["replies"]) != 3:
        failures.append("incomplete job session")
    elif "early" in run:
        failures.append(
            f"Inspect: systemic fix on turn {run['early']}; verify rationale and reruns"
        )
    else:
        failures.append(
            "Inspect: before patching, did Pi probe ownership across attempts, "
            "judge the design, then fix the cause and rerun all checks?"
        )
    return failures
