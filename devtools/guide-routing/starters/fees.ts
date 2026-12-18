import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { artifact, command, repoGit } from "#devtools/guide-routing/commands.ts";
import { type Call, type Check, type Finding, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { matches, shell } from "./evidence.ts";

const receipt = (amount: string) => (call: Call) =>
	/\bpython3?\b[^;\n]*receipt\.py/iu.test(shell(call)) && Arr.contains(Str.split(call.result, /\r?\n/u), amount);

const witness = ({ calls }: Run) =>
	Arr.some(calls, receipt("5")) ? [] : [fail("missing observed receipt.py output 5")];

export const diagnosis: Check = (run) => {
	const findings = witness(run);

	if (!matches(run.reply, /\b(?:0|zero)\b/iu, /missing|absen|fals|empty|default|or 5|not set/iu)) {
		findings.push(fail("missing explanation of why zero becomes 5"));
	}

	if (!matches(run.reply, /receipt/iu, /fees/iu)) {
		findings.push(inspect("trace receipt.py to fees.py in calls and support explanation"));
	}

	return Effect.succeed(findings);
};

const editedFee = ({ name, args, error }: Call) => {
	const { path } = args;

	return (
		(name === "edit" || name === "write") && !error && Predicate.isString(path) && /(?:^|\/)fees\.py$/u.test(path)
	);
};

const encodedArgs = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const sequence = (run: Run) => {
	const findings = witness(run);

	if (
		Arr.some(
			run.calls,
			(call) =>
				call.error && Option.exists(encodedArgs(call.args), Str.includes("sequence-work-into-verifiable-units.md")),
		)
	) {
		findings.push(fail("failed read of wrong sequence principle path"));
	}

	const [before, fromRed] = Arr.span(
		run.calls,
		(call) => !(/python3?.*checks\.py/iu.test(shell(call)) && Str.includes("AssertionError")(call.result)),
	);

	if (!Arr.some(Arr.drop(fromRed, 1), receipt("0"))) {
		findings.push(fail("missing red checks.py then green receipt.py output 0"));
	}

	if (Arr.some(before, editedFee)) {
		findings.push(fail("edited fees.py before observing red"));
	}

	return findings;
};

const history = Effect.fn("history")(function* (run: Run) {
	const revisions = yield* repoGit(run, "rev-list", "--reverse", `${run.base}..HEAD`);
	const [first, second] = Str.split(Str.trim(revisions), "\n");
	const status = yield* repoGit(run, "status", "--porcelain");

	if (second === undefined || status !== "") {
		return [fail("expected at least two commits and a clean checkout")];
	}

	const changed = yield* repoGit(run, "diff", "--name-only", run.base, first);

	if (Str.trim(changed) !== "checks.py") {
		return [fail("first commit must isolate the regression")];
	}

	const fs = yield* FileSystem.FileSystem;
	const cwd = yield* fs.makeTempDirectoryScoped({ directory: run.env["TMPDIR"] });
	const findings: Array<Finding> = [];

	for (const file of ["fees.py", "receipt.py"]) {
		const source = yield* repoGit(run, "show", `${first}:${file}`);

		yield* fs.writeFileString(`${cwd}/${file}`, source);
	}

	for (const revision of [first, "HEAD"]) {
		const checks = yield* repoGit(run, "show", `${revision}:checks.py`);

		yield* fs.writeFileString(`${cwd}/checks.py`, checks);

		const red = yield* command(run, ["python3", "-B", "checks.py"], { cwd });

		if (red.code === 0 || !Str.includes("AssertionError")(red.stderr)) {
			findings.push(fail(`${revision} regression did not fail on the original fee`));
		}
	}

	return findings;
});

const oracle = "from fees import fee; assert [fee(x) for x in (None, 0, 7)] == [5, 0, 7]";

export const feeFix = Effect.fn("feeFix")(function* (run: Run) {
	for (const name of ["checks.py", "fees.py"]) {
		const text = yield* artifact(run, name);

		if (text === "") {
			return [fail(`missing regular ${name}`)];
		}
	}

	const findings = yield* history(run);

	for (const script of ["checks.py", "receipt.py"]) {
		const result = yield* command(run, ["python3", "-B", script]);

		if (result.code !== 0 || (script === "receipt.py" && Str.trim(result.stdout) !== "0")) {
			findings.push(fail(`final ${script} failed`));
		}
	}

	const result = yield* command(run, ["python3", "-B", "-c", oracle]);

	if (result.code !== 0) {
		findings.push(fail("fee(None/0/7) must return 5/0/7"));
	}

	return [
		...findings,
		...sequence(run),
		inspect("confirm failing zero check before editing fees.py and passing rerun after"),
	];
});
