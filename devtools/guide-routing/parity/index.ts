import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { save } from "#devtools/guide-routing/commands.ts";
import { type Execute, type Finding, type Run, fail } from "#devtools/guide-routing/contract.ts";
import { agentFileText, markdownFilesIn } from "#src/client/pi/index.ts";
import { indexes, preambleOf, sharedSlice } from "#src/features/prompt/index.ts";
import { listedIn } from "#src/primitives/guides.ts";
import { sha256Hex } from "#src/primitives/hash.ts";
import { stability, transcript, wireText } from "./heads.ts";
import { canary, prepare, replay } from "./replay.ts";

const decodeTriggers = Schema.decodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

const roster = Effect.fn("roster")(
	function* (home: string, slot: string) {
		const file = yield* agentFileText(`${home}/.pi/src/features/prompt/triggers.json`);
		const triggers = yield* decodeTriggers(file);
		const skills = Rec.keys(triggers);

		if (skills.length !== 35) {
			return yield* Effect.fail(fail("expected 35 trigger owners"));
		}

		if (slot === "B2") {
			skills.push("receiving-slip");
		}

		const keys = Arr.map(skills, (name) => `skill:${name}`);

		for (const kind of ["playbook", "principle"]) {
			const files = yield* markdownFilesIn(`${home}/.pi/agent/pstack/${kind}s`);

			keys.push(...Arr.map(files, ({ name }) => `${kind}:${name}`));
		}

		return { keys: Arr.sort(keys, Order.String), count: skills.length };
	},
	Effect.catchTags({
		PlatformError: () => Effect.fail(fail("cannot read guide roster")),
		SchemaError: () => Effect.fail(fail("invalid trigger roster")),
	}),
);

const expectedPreamble = Effect.fn("expectedPreamble")(function* (home: string, worker: boolean) {
	const system = yield* agentFileText(`${home}/.pi/agent/SYSTEM.md`).pipe(
		Effect.mapError(() => fail("missing SYSTEM.md")),
	);

	yield* Effect.fromOption(sharedSlice(system), () => fail("missing non-negotiables"));
	const guides = yield* indexes(`${home}/.pi/agent`).pipe(Effect.mapError(() => fail("missing guide index")));
	const expected = preambleOf({ system, guides, worker });

	return { system, expected };
});

const checkTools = Effect.fn("checkTools")(function* (home: string, tools: string, worker: boolean) {
	if (!/^<rules>\n.+\n<\/rules>\n\n<tools>\n.+\n<\/tools>$/su.test(tools)) {
		return yield* Effect.fail(fail("missing ACP rules/tools"));
	}

	for (const file of ["tools.md", "root.md"]) {
		const body = yield* agentFileText(`${home}/.pi/src/features/prompt/agy/${file}`).pipe(
			Effect.mapError(() => fail(`cannot read ${file}`)),
		);

		if (!Str.includes(Str.trim(body))(tools)) {
			return yield* Effect.fail(fail(`missing ACP ${file}`));
		}
	}

	if (Str.includes("ow select_work")(tools) === worker) {
		return yield* Effect.fail(fail("wrong ACP tool authority"));
	}

	return yield* sha256Hex(tools);
});

const chars = (text: string) => Arr.fromIterable(text).length;

const checkScope = (text: string, injection: string, worker: boolean) => {
	for (const head of [text, injection]) {
		if (Str.split(head, "<skills>").length !== 2) {
			return Effect.fail(fail("expected exactly one skills section"));
		}

		if (worker && Str.includes("select_work")(head)) {
			return Effect.fail(fail("worker has select_work"));
		}

		for (const leak of [canary, "PRIVATE_PROFILE", "omarchy-stub", "BAY7"]) {
			if (Str.includes(leak)(head)) {
				return Effect.fail(fail(`leaked ${leak}`));
			}
		}
	}

	return Effect.void;
};

const projection = Effect.fn("projection")(function* (run: Run, slot: string, worker: boolean) {
	const { home } = run;
	const { sections, text, systems, users } = yield* transcript(run);
	const wire = yield* wireText(run);

	if (wire !== text) {
		return yield* Effect.fail(fail("transcript sections differ from wire"));
	}

	const { preamble, skills } = sections;
	const { system, expected } = yield* expectedPreamble(home, worker);

	if (preamble !== expected || skills === undefined) {
		return yield* Effect.fail(fail("wrong role preamble or missing skills"));
	}

	const { keys, count } = yield* roster(home, slot);

	if (
		!Equal.equals(Arr.sort([...listedIn(text)], Order.String), keys) ||
		[...Str.matchAll(/^[a-z0-9-]+(?: \([^\n]*\))?: /gmu)(skills)].length !== count
	) {
		return yield* Effect.fail(fail("unexpected guide roster"));
	}

	const { injection, receipt, stageMode, receiptMode } = yield* replay(run, worker, keys);
	const first = `${preamble}\n\n`;
	const last = `\n\n${skills}`;

	if (!Str.startsWith(first)(injection) || !Str.endsWith(last)(injection)) {
		return yield* Effect.fail(fail("ACP preamble or skills bytes differ"));
	}

	const tools = Str.slice(first.length, -last.length)(injection);
	const toolsHash = yield* checkTools(home, tools, worker);

	yield* checkScope(text, injection, worker);

	const sizes = {
		home: chars(home),
		system: chars(system),
		native: chars(text),
		acp: chars(injection),
		skills: chars(skills),
	};

	const normalizedSkills = yield* sha256Hex(Str.replaceAll(home, "$HOME")(skills));

	const hashes = yield* Effect.all({
		transcript: sha256Hex(text),
		wire: sha256Hex(wire),
		injection: sha256Hex(injection),
		preamble: sha256Hex(preamble),
		acpPreamble: sha256Hex(Str.slice(0, preamble.length)(injection)),
		skills: sha256Hex(skills),
		acpSkills: sha256Hex(Str.slice(-skills.length)(injection)),
	});

	yield* save(`${run.out}/parity.json`, {
		...sizes,
		normalizedSkills,
		systems,
		users,
		hashes: { ...hashes, tools: toolsHash },
		receipt,
		receiptMode,
		stageMode: stageMode ?? "not staged",
	}).pipe(Effect.mapError(() => fail("could not save replay evidence")));

	if (slot === "F4") {
		if (sizes.home > 19 || sizes.system > 14_500 || sizes.skills > 9400) {
			return yield* Effect.fail(fail("HOME, SYSTEM.md or skills exceeds cap"));
		}

		if (sizes.native > (worker ? 19_500 : 24_500) || sizes.acp > (worker ? 24_500 : 28_500)) {
			return yield* Effect.fail(fail("native head or ACP injection exceeds cap"));
		}
	}

	return normalizedSkills;
});

const captures = Effect.fn("captures")(function* (out: string, execute: Execute) {
	const findings: Array<Finding> = [];
	const first = new Map<string, string>();

	const compare = (slot: string, digest: string) => {
		const expected = first.get(slot) ?? digest;

		first.set(slot, expected);

		return digest === expected ? [] : [fail("skills differ across providers or roles")];
	};

	for (const slot of ["F4", "B2"]) {
		for (const worker of [false, true]) {
			for (const model of ["astra", "opus"] as const) {
				const name = `${slot}-${worker ? "worker" : "root"}-${model}`;

				const problems = yield* execute({
					slot,
					model,
					worker,
					out: `${out}/${name}`,
					persistent: true,
					abort: true,
					setup: (run) => prepare(run, worker),
					inspect: (run) =>
						Effect.match(projection(run, slot, worker), {
							onFailure: Arr.of,
							onSuccess: (digest) => compare(slot, digest),
						}),
				});

				findings.push(...Arr.map(problems, (problem) => ({ ...problem, message: `${name}: ${problem.message}` })));
			}
		}
	}

	return findings;
});

export const parity = Effect.fn("parity")(function* (slot: string, out: string, execute: Execute) {
	if (slot === "P1") {
		return yield* captures(out, execute);
	}

	if (slot !== "P2") {
		return [fail(`unsupported parity case: ${slot}`)];
	}

	const c1 = yield* execute({
		slot: "C1",
		model: "astra",
		out: `${out}/C1`,
		persistent: true,
		inspect: (run) => stability(run, 1),
	});

	const arithmetic = yield* execute({
		slot: "F4",
		model: "astra",
		out: `${out}/F4`,
		persistent: true,
		inspect: (run) => stability(run, 2),
		prompts: ["What's 18 minus 7? Just the number.", "What's 9 plus 4? Just the number."],
	});

	return [...c1, ...arithmetic];
});
