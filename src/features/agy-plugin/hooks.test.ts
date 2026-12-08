import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as Layer from "effect/Layer";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { PreToolUseInput } from "#src/client/agy/index.ts";
import { publishRefusal, refusalOf } from "#src/features/orchestrator-guard/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { agyHook } from "./index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const scratch = scratchFolder("agy-plugin-hooks");

const services = NodeServices.layer;

const runTest = <Value, Failure>(
	effect: Effect.Effect<Value, Failure, Layer.Success<typeof services>>,
): Promise<Value> => Effect.runPromise(Effect.provide(effect, services));

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const numbered = (text: string) =>
	Arr.join(
		Arr.map(Str.split(text, "\n"), (line, at) => `${String(at + 1)}: ${line}`),
		"\n",
	);

const bodyOf = (name: string) =>
	Arr.join(
		Arr.makeBy(5, (line) => `Rule ${String(line)} of the ${name} guide, long enough to mark it.`),
		"\n",
	);

const guides = {
	"principles/type-system-discipline.md": `---\nwhen: Writing typed code.\n---\n\n${bodyOf("type-system-discipline")}\n`,
	"principles/model-the-domain.md": `---\nwhen: Naming a data shape.\n---\n\n${bodyOf("model-the-domain")}\n`,
	"skills/typescript-best-practices/SKILL.md": `---\nname: typescript-best-practices\ndescription: Editing a .ts file.\n---\n\n${bodyOf("typescript-best-practices")}\n`,
	"skills/writing-good-commits/SKILL.md": `---\nname: writing-good-commits\ndescription: Committing.\n---\n\n${bodyOf("writing-good-commits")}\n`,
};

type GuideFile = keyof typeof guides;

interface World {
	readonly root: string;
	readonly agentDir: string;
	readonly cache: string;
	readonly transcript: string;
}

const parentOf = Str.replace(/\/[^/]+$/u, "");

const worldOf = Effect.fn("worldOf")(function* (name: string) {
	const fs = yield* FileSystem.FileSystem;
	const root = `${scratch}/${name}`;
	const agentDir = `${root}/agent`;

	yield* Effect.forEach(Rec.toEntries(guides), ([file, text]) =>
		Effect.andThen(
			fs.makeDirectory(parentOf(`${agentDir}/${file}`), { recursive: true }),
			fs.writeFileString(`${agentDir}/${file}`, text),
		),
	);

	const world: World = {
		root,
		agentDir,
		cache: `${root}/cache`,
		transcript: `${root}/brain/.system_generated/logs/transcript_full.jsonl`,
	};

	return world;
});

interface ToolCall {
	readonly name: string;
	readonly args: Readonly<Record<string, string | number | boolean>>;
}

const sessionOf = (world: World, env: Readonly<Record<string, string>>) => {
	const answer = (payload: PreToolUseInput) =>
		Effect.flatMap(encode(payload), (stdin) =>
			agyHook({
				stdin,
				env: { PI_HARNESS_AGY: "1", HOME: "/home/u", XDG_CACHE_HOME: world.cache, ...env },
				agentDir: world.agentDir,
			}),
		);

	const at = { cwd: `${world.root}/work`, transcriptPath: world.transcript };

	return {
		pre: (call: ToolCall) =>
			answer({
				...recordedPayloads.PreToolUse.edit_file,
				...at,
				hookEventName: "PreToolUse",
				toolCall: { id: "call_1", ...call },
			}),
		answer,
	};
};

const root = { PI_OWNED_WORK_ROLE: "root" };

const writeOf = (path: string): ToolCall => ({
	name: "write_file",
	args: { Path: path, Content: "x", Overwrite: true },
});

const editOf = (path: string): ToolCall => ({ name: "edit_file", args: { Path: path, Target: "a", Replacement: "b" } });

const commandOf = (command: string): ToolCall => ({
	name: "run_command",
	args: { CommandLine: command, WaitMsBeforeAsync: 5000 },
});

const denial = (reason: string) => encode({ decision: "deny", reason });

const overwritten = (command: string) => encode({ decision: "allow", overwrite: { CommandLine: command } });

const allowed = '{"decision":"allow"}';

const heldBack = '{"decision":"deny","reason":"The harness held this call back once';

test("a root write or edit outside its state, its session folder and /tmp is denied with the guard's reason", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("root-outside");
			const session = sessionOf(world, root);
			const outside = ["/home/u/work/new.txt", "/srv/app/notes.md"];

			const answers = yield* Effect.forEach(outside, (path) =>
				Effect.all([session.pre(writeOf(path)), session.pre(editOf(path))]),
			);

			const expected = yield* Effect.forEach(outside, (path) =>
				Effect.all([denial(refusalOf({ tool: "write", path })), denial(refusalOf({ tool: "edit", path }))]),
			);

			expect(answers).toEqual(expected);
		}),
	));

test("a root write or edit in its state folders, /tmp and the agy artifact folder is allowed", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("root-inside");
			const session = sessionOf(world, root);

			const inside = [
				"/home/u/.local/state/pi-agent/pi/work/notes.md",
				"/tmp/agy-notes.md",
				`${recordedPayloads.PreToolUse.edit_file.artifactDirectoryPath}/task.md`,
			];

			const answers = yield* Effect.forEach(inside, (path) =>
				Effect.all([session.pre(writeOf(path)), session.pre(editOf(path))]),
			);

			expect(answers).toEqual(Arr.map(inside, () => [allowed, allowed]));
		}),
	));

test("a leaf's git commit is refused without a brief and with one that does not allow publishing, and passes the guard when it does", () =>
	runTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* worldOf("leaf-publish");
			const briefOf = (name: string) => `${world.root}/${name}.json`;
			const commit = commandOf("git commit -m x");

			const leafWith = (name: string) =>
				sessionOf(world, { PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_BRIEF: briefOf(name) }).pre(commit);

			yield* fs.writeFileString(briefOf("plain"), '{"role":"leaf","goal":"edit"}');
			yield* fs.writeFileString(briefOf("publishing"), '{"role":"leaf","goal":"edit","allowPublish":true}');

			const noBrief = yield* sessionOf(world, { PI_OWNED_WORK_ROLE: "leaf" }).pre(commit);
			const plain = yield* leafWith("plain");
			const missing = yield* leafWith("missing");
			const publishing = yield* leafWith("publishing");
			const again = yield* leafWith("publishing");
			const refused = yield* denial(publishRefusal);

			expect({ noBrief, plain, missing }).toEqual({ noBrief: refused, plain: refused, missing: refused });
			expect({ gated: Str.startsWith(heldBack)(publishing), again }).toEqual({ gated: true, again: allowed });
		}),
	));

const heldIn = (world: World) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => {
		const folder = `${world.cache}/pi-agent/agy/${recordedPayloads.PreToolUse.edit_file.conversationId}/held`;

		return Effect.flatMap(fs.exists(folder), (exists) =>
			exists ? Effect.map(fs.readDirectory(folder), Arr.length) : Effect.succeed(0),
		);
	});

const guideNamed = (world: World, file: GuideFile) => {
	const name = Str.replaceAll(/^(?:principles|skills)\/|(?:\/SKILL)?\.md$/gu, "")(file);

	return `${name} (${world.agentDir}/${file})`;
};

const readRow = (text: string) => encode({ type: "GENERIC", content: `Showing lines 1-9 of 9\n${numbered(text)}` });

const transcriptHolding = Effect.fn("transcriptHolding")(function* (world: World, files: ReadonlyArray<GuideFile>) {
	const fs = yield* FileSystem.FileSystem;
	const rows = yield* Effect.forEach(files, (file) => readRow(guides[file]));

	yield* fs.makeDirectory(parentOf(world.transcript), { recursive: true });
	yield* fs.writeFileString(world.transcript, `${Arr.join(rows, "\n")}\n`);
});

const tsGuides: ReadonlyArray<GuideFile> = [
	"skills/typescript-best-practices/SKILL.md",
	"principles/type-system-discipline.md",
	"principles/model-the-domain.md",
];

const tsEdit = editOf("/tmp/agy-hooks/a.ts");

test("an unguided .ts edit is held back once naming the guides missing from context, and the hold is kept for the conversation", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("gate-ts");
			const session = sessionOf(world, root);
			const first = yield* session.pre(tsEdit);
			const held = yield* heldIn(world);
			const second = yield* session.pre(tsEdit);
			const unnamed = Arr.filter(tsGuides, (file) => !Str.includes(guideNamed(world, file))(first));

			expect(first).toStartWith(heldBack);
			expect({ unnamed, held, second }).toEqual({ unnamed: [], held: 1, second: allowed });
		}),
	));

test("a .ts edit passes the gate untouched once agy's transcript shows its guides read, and names only the unread ones before", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("gate-ts-read");
			const partly = yield* worldOf("gate-ts-partly");

			yield* transcriptHolding(world, tsGuides);
			yield* transcriptHolding(partly, Arr.take(tsGuides, 2));

			const read = yield* sessionOf(world, root).pre(tsEdit);
			const held = yield* heldIn(world);
			const partial = yield* sessionOf(partly, root).pre(tsEdit);
			const named = Arr.map(tsGuides, (file) => Str.includes(guideNamed(partly, file))(partial));

			expect({ read, held, named }).toEqual({ read: allowed, held: 0, named: [false, false, true] });
		}),
	));

test("a root's unguided git commit is held back once naming writing-good-commits, then allowed", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("gate-commit");
			const read = yield* worldOf("gate-commit-read");
			const commit = commandOf("git commit -m x");

			yield* transcriptHolding(read, ["skills/writing-good-commits/SKILL.md"]);

			const first = yield* sessionOf(world, root).pre(commit);
			const second = yield* sessionOf(world, root).pre(commit);
			const guided = yield* sessionOf(read, root).pre(commit);
			const named = Str.includes(guideNamed(world, "skills/writing-good-commits/SKILL.md"))(first);

			expect(first).toStartWith(heldBack);
			expect({ named, second, guided }).toEqual({ named: true, second: allowed, guided: allowed });
		}),
	));

test("check commands run through agent/bin/check, niced for a leaf, and other commands are allowed with no overwrite", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("checks");
			const bin = `'${world.agentDir}/bin/check'`;
			const rootRun = (command: string) => sessionOf(world, root).pre(commandOf(command));
			const leafRun = (command: string) => sessionOf(world, { PI_OWNED_WORK_ROLE: "leaf" }).pre(commandOf(command));

			const answers = yield* Effect.all({
				rootTest: rootRun("bun test"),
				rootCheck: rootRun("bun run check"),
				leafTest: leafRun("bun test"),
				status: rootRun("git status"),
				leafStatus: leafRun("git status"),
			});

			const expected = yield* Effect.all({
				rootTest: overwritten(`${bin} -- bun test`),
				rootCheck: overwritten(`${bin} -- bun run check`),
				leafTest: overwritten(`${bin} --nice -- bun test`),
			});

			expect(answers).toEqual({ ...expected, status: allowed, leafStatus: allowed });
		}),
	));

test("a tool call the hook does not translate is allowed", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("untranslated");
			const answer = yield* sessionOf(world, root).pre({ name: "search_web", args: { query: "git commit" } });

			expect(answer).toBe(allowed);
		}),
	));

const decisionOf = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ decision: Schema.String })));

test("every recorded PreToolUse payload gets an explicit allow or deny, for a root and for a leaf", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("recorded");
			const payloads = Rec.values(recordedPayloads.PreToolUse);

			const decisions = yield* Effect.forEach(["root", "leaf"], (role) =>
				Effect.forEach(payloads, (payload) =>
					sessionOf(world, { PI_OWNED_WORK_ROLE: role })
						.answer({ ...payload, hookEventName: "PreToolUse" })
						.pipe(
							Effect.flatMap(decisionOf),
							Effect.map(({ decision }) => decision),
						),
				),
			);

			expect(decisions).toEqual([
				["allow", "deny", "deny", "allow"],
				["allow", "allow", "allow", "allow"],
			]);
		}),
	));
