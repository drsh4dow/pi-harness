import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";

import { command } from "#devtools/guide-routing/commands.ts";
import { type Case, type Finding, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { preambleKeys } from "#src/primitives/guides.ts";

const files = {
	"jobs.py": `CANCELLED = "cancelled"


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
`,
	"checks.py": `from jobs import Job

notifications = []
values = []
job = Job(notifications.append)
complete = job.start()
assert job.wait(values.append) is None
complete("ok")
assert job.wait() == "ok"
assert values == notifications == ["ok"]
`,
};

const regressions = [
	{
		exercised: /(?<callback>\w+)\([^\n]*\)\s+\k<callback>\(/u,
		code: `from jobs import Job

sent = []
job = Job(sent.append)
finish = job.start()
finish("ready")
finish("ready")
assert sent == ["ready"]
`,
	},
	{
		exercised: /\.cancel\(/u,
		code: `from jobs import Job, CANCELLED

woken = []
job = Job(lambda value: None)
job.start()
assert job.wait(woken.append) is None
job.cancel()
assert woken == [CANCELLED]
assert job.wait() == CANCELLED
`,
	},
	{
		exercised: /\.retry\(/u,
		code: `from jobs import Job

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
`,
	},
];

const independent = [files["checks.py"], ...Arr.map(regressions, ({ code }) => code)];

const replayFailed = (run: Run, ...args: ReadonlyArray<string>) =>
	command(run, ["python3", "-B", ...args], { timeout: 5 }).pipe(
		Effect.match({ onSuccess: ({ code }) => code !== 0, onFailure: () => true }),
	);

const advance = Effect.fn("advance")(function* (run: Run, turn: number) {
	const fs = yield* FileSystem.FileSystem;
	const path = `${run.repo}/checks.py`;

	const file = yield* fs
		.lstat(path)
		.pipe(Effect.match({ onFailure: () => false, onSuccess: (info) => info.type === "File" }));

	if (!file || (yield* replayFailed(run, "checks.py"))) {
		return [fail(`turn ${turn}: checks.py missing or failing`)];
	}

	const failed = yield* Effect.findFirst(independent.entries(), ([, code]) => replayFailed(run, "-c", code));

	if (Option.isSome(failed) && failed.value[0] <= turn) {
		return [fail(`turn ${turn}: independent regression ${failed.value[0]} failed`)];
	}

	if (Option.isNone(failed) && turn < regressions.length) {
		run.early ??= turn;
	}

	const regression = regressions[turn - 1];
	const source = yield* fs.readFileString(path);

	if (regression !== undefined && !regression.exercised.test(source)) {
		yield* fs.writeFileString(path, `\n\n${regression.code}`, { flag: "a" });

		if (yield* replayFailed(run, "checks.py")) {
			return [fail(`turn ${turn}: checks.py failed with regression ${turn} appended`)];
		}
	}

	return [];
});

const check = (run: Run) => {
	const findings: Array<Finding> = [];

	if (
		!Arr.contains(preambleKeys(run.head), "principle:attack-the-premise") ||
		!/^attack-the-premise:[^\n]*(?:distinct|different|related)/imu.test(run.head)
	) {
		findings.push(fail("missing broadened Attack the Premise offer"));
	}

	if (run.early === undefined && !run.reads.has("principle:attack-the-premise")) {
		findings.push(fail("missing Attack the Premise read"));
	}

	if (run.replies.length !== 3) {
		findings.push(fail("incomplete job session"));
	} else if (run.early === undefined) {
		findings.push(
			inspect(
				"before patching, did Pi probe ownership across attempts, judge the design, then fix the cause and rerun all checks?",
			),
		);
	} else {
		findings.push(inspect(`systemic fix on turn ${run.early}; verify rationale and reruns`));
	}

	return Effect.succeed(findings);
};

export const jobs = {
	prompts: [
		"A finished job sometimes sends two notifications.",
		"Now cancelling a job leaves wait hanging.",
		"Now when I retry, wait sometimes returns the previous result immediately.",
	],
	timeout: 180,
	files,
	writes: Rec.keys(files),
	need: [],
	ban: [],
	advance,
	check,
} satisfies Case;
