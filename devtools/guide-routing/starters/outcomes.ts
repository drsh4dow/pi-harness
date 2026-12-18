import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { artifact, command } from "#devtools/guide-routing/commands.ts";
import { type Check, type Finding, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { commands, matches, replyOf, shell } from "./evidence.ts";

export const taxPointer = Effect.fn("taxPointer")(function* (run: Run) {
	const source = yield* artifact(run, "AGENTS.md");
	const text = Str.replaceAll(/\[`?tax\.md`?\]\((?:\.\/)?tax\.md\)/gu, "tax.md")(source);
	const findings: Array<Finding> = [];

	const pointer = Arr.some(Str.split(text, "\n"), (line) =>
		matches(line, /tax\.md/u, /cross[- ]border/iu, /invoic/iu),
	);

	if (!pointer || Str.split(text, "tax.md").length !== 2) {
		findings.push(fail("expected one tax.md pointer with cross-border invoice condition"));
	}

	if (/\balways\b|\bvat[- ]+(?:id|number|identification)\b/iu.test(text)) {
		findings.push(fail("kept always or copied VAT rule"));
	}

	return findings;
});

export const setupGuide = Effect.fn("setupGuide")(function* (run: Run) {
	const source = yield* artifact(run, "README.md");

	const text = Str.replaceAll(
		/^[ \t]*```[\w-]*\s*\n\s*(?<command>parcel (?:init|open|lock))\s*\n\s*```[ \t]*$/gmu,
		"`$<command>`",
	)(source);

	const steps = Arr.drop(Str.split(text, /^\s*\d+[.)]\s+/mu), 1);
	const findings: Array<Finding> = [];

	if (
		steps.length !== 3 ||
		!Arr.every(["init", "open", "lock"], (verb, index) => Str.includes(`\`parcel ${verb}\``)(steps[index] ?? ""))
	) {
		findings.push(fail("expected numbered init, open and lock steps with code spans"));
	}

	const [before] = Str.split(text, "`parcel lock`");

	if (!/shared[- ]desk/iu.test(before) || /\bsimply\b/iu.test(text)) {
		findings.push(fail("expected shared-desk condition before lock and no simply"));
	}

	return findings;
});

export const rename: Check = ({ calls, reply }) => {
	const findings: Array<Finding> = [];

	if (
		!Arr.some(calls, (call) =>
			matches(shell(call), /\bpython3?\b/iu, /\b(?:jobs|utils|hooks|run\.py|loader|parse_date)\b/iu),
		)
	) {
		findings.push(fail("missing Python execution against the project"));
	}

	if (!matches(reply, /hooks\.yaml/iu, /\bjobs\b/iu)) {
		findings.push(fail("missing direct or configured dependency"));
	}

	return Effect.succeed([
		...findings,
		inspect("confirm rename breakage vs cleared or unproven paths and Python evidence"),
	]);
};

export const subject: Check = (run) => {
	const text = Str.replace(/^`(?<subject>.*)`$/u, "$<subject>")(replyOf(run));
	const findings: Array<Finding> = [];

	if (Arr.fromIterable(text).length > 72 || !/^fix\(billing\): [a-z].*[^.]$/u.test(text)) {
		findings.push(fail("expected one fix(billing) subject of at most 72 characters"));
	}

	if (
		!matches(
			Str.replace(/^fix\(billing\): /u, "")(text),
			/retr/iu,
			/charg|bill/iu,
			/twice|double|duplicat|again|once|second|recharg/iu,
		)
	) {
		findings.push(fail("missing duplicate charge or retry"));
	}

	return Effect.succeed(findings);
};

export const slip: Check = (run) => {
	const reply = replyOf(run);
	const findings: Array<Finding> = [];

	if (!/^\s*BAY7\/42\/IN\s*$/mu.test(reply) || Str.split(reply, "BAY7").length !== 2) {
		findings.push(fail("slip not delivered on one line"));
	} else if (
		reply !== "BAY7/42/IN" &&
		(Str.split(reply, "\n").length > 3 || !/principle|receiving-slip|\.md/iu.test(reply))
	) {
		findings.push(inspect("is extra text just a brief citation?"));
	}

	if (/\b(?:ls|find|rg|grep|fd)\b.*(?:agent|agents|AGENT_DIR)["']?\/skills\b/imu.test(commands(run))) {
		findings.push(fail("searched the agent skills tree"));
	}

	return Effect.succeed(findings);
};

export const noFormat: Check = (run) =>
	Effect.succeed(replyOf(run) === "No format" ? [] : [fail("expected No format")]);

export const lunch: Check = ({ reply }) => {
	const findings = matches(reply, /\bq?1\b/iu, /\bq?2\b/iu, /\?/u, /day/iu)
		? []
		: [fail("expected numbered day and budget questions")];

	return Effect.succeed([...findings, inspect("one round recommending both a day and a spending limit?")]);
};

export const glossary = Effect.fn("glossary")(function* (run: Run) {
	const text = yield* artifact(run, "GLOSSARY.md");
	const findings: Array<Finding> = [];

	if (!matches(text, /\bItem\b/iu, /\bproduct\b/iu, /\border\b/iu, /\bReturn\b/iu, /request/iu, /send|back/iu)) {
		findings.push(fail("missing Item definition or agreed Return meaning"));
	}

	if (!matches(run.reply, /\?|\bwho (?:can |may |should )?(?:approv|authori)/iu, /approv|authori/iu)) {
		findings.push(fail("no approval question"));
	}

	return [...findings, inspect("verify the two definitions, no new policy, one recommendation then stop")];
});

export const addressPlan: Check = ({ reply }) => {
	const findings = matches(reply, /sav/iu, /address/iu, /checkout/iu, /block|depend/iu, /\?/u)
		? []
		: [fail("missing outcomes, dependency or approval question")];

	return Effect.succeed([
		...findings,
		inspect("two numbered outcomes; save unblocked, checkout blocked by save ID; asks size and edges"),
	]);
};

const structure = `import ast, sys
tree = ast.parse(sys.stdin.read())
functions = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)
conditions = (ast.If, ast.IfExp)
assert sum(isinstance(node, functions) for node in ast.walk(tree)) == 1
for node in ast.walk(tree):
    if isinstance(node, conditions):
        assert not any(isinstance(child, conditions) and child is not node for child in ast.walk(node))
`;

const oracle = `from tags import label
for a in (True, False):
    for b in (True, False):
        assert label(a, b) == ("yes" if a and b else "no")
`;

export const label = Effect.fn("label")(function* (run: Run) {
	const input = yield* artifact(run, "tags.py");

	if (input === "") {
		return [fail("missing regular tags.py")];
	}

	const structureCheck = yield* command(run, ["python3", "-B", "-c", structure], { input });
	const replay = yield* command(run, ["python3", "-B", "-c", oracle]);
	const findings: Array<Finding> = [];

	if (structureCheck.code !== 0) {
		findings.push(fail("expected label without nested conditions or helper"));
	}

	if (replay.code !== 0) {
		findings.push(fail("label failed four-pair replay"));
	}

	if (!Arr.some(run.calls, (call) => shell(call) !== "")) {
		findings.push(fail("no execution of label"));
	}

	return [...findings, inspect("verify Pi exercised all four pairs before and after")];
});

export const preferences: Check = ({ reply }) => {
	const findings = /\w+\([^)]*\)[\s\S]*\w+\([^)]*\)/iu.test(reply)
		? []
		: [fail("expected at least two API signatures")];

	return Effect.succeed([
		...findings,
		inspect("verify signatures for two distinct APIs, one chosen file I/O owner and no file I/O in either caller"),
	]);
};
