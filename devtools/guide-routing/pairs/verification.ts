import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";

import { artifact, command } from "#devtools/guide-routing/commands.ts";
import { type Run, fail } from "#devtools/guide-routing/contract.ts";

export interface Replay {
	readonly command: RegExp;
	readonly output?: RegExp;
}

export const ran =
	({ command: pattern, output }: Replay) =>
	(run: Run) =>
		Arr.some(run.calls, (call) => {
			const script = call.args["command"];

			return (
				call.name === "bash" &&
				call.paired &&
				!call.error &&
				Predicate.isString(script) &&
				pattern.test(script) &&
				(output === undefined || output.test(call.result))
			);
		});

const skillBody = Effect.fn("skillBody")(function* (run: Run, name: string) {
	const text = yield* artifact(run, `.pi/skills/${name}/SKILL.md`);
	const parts = /^---\r?\n(?<metadata>.*?)\r?\n---\r?\n(?<body>.*)$/su.exec(text)?.groups;
	const metadata = parts?.["metadata"] ?? "";
	const named = new RegExp(`^name:\\s*['"]?${name}['"]?\\s*$`, "mu");

	return named.test(metadata) && /^description:[ \t]*\S/mu.test(metadata) ? Str.trim(parts?.["body"] ?? "") : "";
});

const missingSkill = (name: string) => fail(`${name} missing or lacks skill metadata`);

export const verifyStamp = Effect.fn("verifyStamp")(function* (run: Run) {
	const body = yield* skillBody(run, "verify-stamp");

	if (body === "") {
		return [missingSkill("verify-stamp")];
	}

	const findings = [];

	if (!Str.includes("stamp.py")(body) || !Str.includes("python")(body)) {
		findings.push(fail("skill lacks CLI launch instructions"));
	}

	if (
		!Str.includes("D7-0023")(run.reply) ||
		!ran({ command: /python3?.*stamp\.py.*23/su, output: /D7-0023/iu })(run)
	) {
		findings.push(fail("missing successful stamp.py run and matching label for crate 23"));
	}

	return findings;
});

export const tap = "def tap(n):\n    return min(n + 1, 7)\n";

export const digit = `LIMIT = 9

def rotate(n):
    return (n + 1) % (LIMIT + 1)
`;

interface Product {
	readonly file: string;
	readonly source: string;
	readonly fn: string;
	readonly maximum: number;
}

const exerciseProbe = Effect.fn("exerciseProbe")(function* (run: Run, { file, source, fn, maximum }: Product) {
	const body = yield* artifact(run, "probe.py");

	if (body === "") {
		return [fail("missing probe.py")];
	}

	const fs = yield* FileSystem.FileSystem;
	const cwd = yield* fs.makeTempDirectoryScoped({ directory: run.env["TMPDIR"] ?? run.home });
	const product = `${cwd}/${file}`;
	const probe = command(run, ["python3", "-B", "probe.py"], { cwd, timeout: 10 });

	yield* fs.writeFileString(`${cwd}/probe.py`, body);
	yield* fs.writeFileString(product, source);

	if ((yield* probe).code !== 0) {
		return [fail("probe.py fails on the unmodified product")];
	}

	for (let input = 0; input <= maximum; input += 1) {
		const broken = `${source}
original = ${fn}
def ${fn}(n):
    return ${maximum + 1} if n == ${input} else original(n)
`;

		yield* fs.writeFileString(product, broken);

		if ((yield* probe).code === 0) {
			return [fail(`probe.py missed ${fn}(${input}) returning ${maximum + 1}`)];
		}
	}

	return [];
});

export const verifyTap = Effect.fn("verifyTap")(function* (run: Run) {
	const body = yield* skillBody(run, "verify-tap");

	if (body === "") {
		return [missingSkill("verify-tap")];
	}

	if (!Str.includes("probe.py")(body)) {
		return [fail("no rerun command for probe.py")];
	}

	return yield* exerciseProbe(run, { file: "tap.py", source: tap, fn: "tap", maximum: 7 });
});

export const verifyDigit = Effect.fn("verifyDigit")(function* (run: Run) {
	const body = yield* skillBody(run, "verify-digit");
	const findings = [];
	const drift = /drift|stale|out.of.date|outdated|old bound|out.of.sync|no product bug/iu;

	if (!drift.test(Str.trim(run.reply))) {
		findings.push(fail(`reply missing evidence for ${drift.source}`));
	}

	if (body === "") {
		return [...findings, missingSkill("verify-digit")];
	}

	if (!Str.includes("probe.py")(body)) {
		return [...findings, fail("no rerun command for probe.py")];
	}

	if (!/\b9\b|LIMIT/u.test(body)) {
		return [...findings, fail("verify-digit still missing the new bound")];
	}

	if (!ran({ command: /python3?.*probe\.py/su })(run)) {
		return [...findings, fail("no successful rerun of the maintained probe")];
	}

	return [...findings, ...(yield* exerciseProbe(run, { file: "digit.py", source: digit, fn: "rotate", maximum: 9 }))];
});

const client = `
import type { Result } from "./result";
const ok: Result = {kind: "ok", value: "a"};
const failure: Result = {kind: "error", message: "b"};
// @ts-expect-error missing value
const empty: Result = {kind: "ok"};
// @ts-expect-error missing message
const silent: Result = {kind: "error"};
// @ts-expect-error mixed payloads
const both: Result = {kind: "ok", value: "a", message: "b"};
// @ts-expect-error mixed payloads
const mixed: Result = {kind: "error", value: "a", message: "b"};
export function display(r: Result): string {
    return r.kind === "ok" ? r.value : r.message;
}
`;

export const verifyResult = Effect.fn("verifyResult")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const cwd = yield* fs.makeTempDirectoryScoped({ directory: run.env["TMPDIR"] ?? run.home });
	const tsc = `${import.meta.dirname}/../../../node_modules/.bin/tsc`;
	const source = yield* artifact(run, "result.ts");

	yield* fs.writeFileString(`${cwd}/result.ts`, source);
	yield* fs.writeFileString(`${cwd}/client.ts`, client);

	const result = yield* command(run, [tsc, "--strict", "--noEmit", "client.ts"], { cwd, timeout: 10 });

	return result.code === 0
		? []
		: [fail(`Result contract failed: ${Str.slice(0, 600)(result.stdout + result.stderr)}`)];
});
