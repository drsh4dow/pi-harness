import { afterAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { entryKind } from "#src/features/state-folder/index.ts";
import {
	answering,
	compact,
	delegateEnv,
	eventFor,
	handled,
	ops,
	ownerEnv,
	readA,
	record,
	reply,
	rootEnv,
	sessionDir,
	sessionWithTask,
	stepsFile,
	task,
} from "./session.fixture.ts";
import { stepsCap } from "./summary.ts";

const scratch = scratchFolder("compaction-test");

const anchorRows = [
	{
		name: "a root carries the STATE.md of the state folder it last wrote to",
		env: rootEnv,
		folder: Option.some({ path: `${scratch}/work`, state: Option.some("# Goal\nShip the parser.") }),
		anchor: `<state-file path="${scratch}/work/STATE.md">\n# Goal\nShip the parser.\n</state-file>\n\n`,
	},
	{
		name: "a delegate carries its task message",
		env: delegateEnv,
		folder: Option.none(),
		anchor: `<task>\n${task}\n</task>\n\n`,
	},
	{ name: "a root without a state folder carries no anchor", env: rootEnv, folder: Option.none(), anchor: "" },
	{
		name: "a root whose STATE.md cannot be read carries no anchor",
		env: rootEnv,
		folder: Option.some({ path: `${scratch}/empty`, state: Option.none<string>() }),
		anchor: "",
	},
];

test.each(anchorRows)("$name", (row) =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const session = sessionWithTask();

			for (const { path, state } of Option.toArray(row.folder)) {
				session.appendCustomEntry(entryKind, { folder: path });
				yield* fs.makeDirectory(path, { recursive: true });

				for (const text of Option.toArray(state)) {
					yield* fs.writeFileString(`${path}/STATE.md`, text);
				}
			}

			const { summary } = yield* compact({
				env: row.env,
				event: eventFor({ session, fileOps: readA }),
				ctx: answering(reply({ text: "Narrative." })).ctx,
			});

			expect(summary).toBe(`Narrative.\n\n${row.anchor}<read-files>\nsrc/a.ts\n</read-files>`);
		}),
	),
);

test("the task carries the parent's answers in order, without deleted text, wakes or retained input", () =>
	run(
		Effect.gen(function* () {
			const session = sessionWithTask();
			const omitted = session.appendMessage({ role: "user", content: "Private note.", timestamp: 1 });

			session.appendMessage(reply({ text: "Which syntax?" }));
			session.appendCustomMessageEntry("owned-work", "Another job finished.", true);

			const corrected = session.appendMessage({ role: "user", content: "Use YAML.", timestamp: 2 });

			session.appendMessage({ role: "user", content: [{ type: "text", text: "Preserve spacing." }], timestamp: 3 });

			const edits = [
				{ id: omitted, replacement: Option.none() },
				{ id: corrected, replacement: Option.some({ content: "Use JSON." }) },
			];

			for (const { id, replacement } of edits) {
				session.appendContextEdit(id, Option.getOrNull(replacement));
			}

			const { summary } = yield* compact({
				env: delegateEnv,
				event: eventFor({ session, fileOps: ops({}) }),
				ctx: answering(reply({ text: "Narrative." })).ctx,
			});

			expect(summary).toBe(`Narrative.\n\n<task>\n${task}\n\nUse JSON.\n\nPreserve spacing.\n</task>`);
		}),
	));

const agySessions = Arr.flatMap(["manual", "threshold", "overflow"] as const, (reason) => [
	{ reason, who: "a root", env: rootEnv },
	{ reason, who: "an ACP leaf", env: delegateEnv },
]);

test.each(agySessions)(
	"a compaction for reason $reason of $who on antigravity is cancelled before any model call, since agy keeps its own context",
	({ reason, env }) =>
		run(
			Effect.gen(function* () {
				const { prompts, ctx } = answering(reply({ text: "Narrative." }));

				const results = yield* handled({
					env,
					event: eventFor({ session: sessionWithTask(), fileOps: readA, reason }),
					ctx: { ...ctx, model: { ...ctx.model, provider: "antigravity" } },
				});

				expect({ results, prompts }).toEqual({ results: [{ cancel: true }], prompts: [] });
			}),
		),
);

const steps = "## Steps\n### feature\n- [x] 1. Name the acceptance criteria.\n- [ ] 2. Trace the affected subsystem.";
const longSteps = Str.padEnd(stepsCap + 1, ".")(steps);

const stepsRows = [
	{
		name: "an owner carries its task message, then its steps file whole",
		steps: Option.some(steps),
		anchor: `<task>\n${task}\n</task>\n\n<steps-file path="${stepsFile}">\n${steps}\n</steps-file>`,
		told: "Do not restate the task message or the steps file",
	},
	{
		name: "an owner whose steps file is over the cap carries its path and the line to read it",
		steps: Option.some(longSteps),
		anchor: `<task>\n${task}\n</task>\n\n<steps-file path="${stepsFile}">\nThis file runs ${String(longSteps.length)} characters, over the ${String(stepsCap)} this summary carries. Read it before you go on.\n</steps-file>`,
		told: "Do not restate the task message or the steps file",
	},
	{
		name: "an owner with no steps file carries its task message",
		steps: Option.none<string>(),
		anchor: `<task>\n${task}\n</task>`,
		told: "Do not restate the task message, which",
	},
];

test.each(stepsRows)("$name", (row) =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* fs.remove(sessionDir, { recursive: true, force: true });
			yield* fs.makeDirectory(sessionDir, { recursive: true });

			for (const text of Option.toArray(row.steps)) {
				yield* fs.writeFileString(stepsFile, text);
			}

			const { prompts, ctx } = answering(reply({ text: "Narrative." }));

			const { summary } = yield* compact({
				env: ownerEnv,
				event: eventFor({ session: sessionWithTask(), fileOps: readA }),
				ctx,
			});

			expect({ summary, told: Arr.map(prompts, Str.includes(row.told)) }).toEqual({
				summary: `Narrative.\n\n${row.anchor}\n\n<read-files>\nsrc/a.ts\n</read-files>`,
				told: [true],
			});
		}),
	),
);

const fed = (narrative: string) => `<previous-narrative>\n${narrative}\n</previous-narrative>`;

test("three compactions keep the union of their file lists and feed each narrative, alone, to the next", () =>
	run(
		Effect.gen(function* () {
			const session = sessionWithTask();
			const narratives = Arr.map(["one", "two", "three"], (name) => Str.padEnd(11_000, ".")(`Narrative ${name}.`));
			const { prompts, ctx } = answering(...Arr.map(narratives, (text) => reply({ text })));

			const first = yield* compact({
				env: delegateEnv,
				event: eventFor({ session, fileOps: ops({ read: ["a.ts"], edited: ["b.ts"] }) }),
				ctx,
			});

			record({ session, entry: first });

			const second = yield* compact({
				env: delegateEnv,
				event: eventFor({ session, fileOps: ops({ read: ["c.ts", "b.ts"], written: ["d.ts"] }) }),
				ctx,
			});

			record({ session, entry: second });

			const third = yield* compact({
				env: delegateEnv,
				event: eventFor({ session, fileOps: ops({ read: ["e.ts"], edited: ["a.ts"] }) }),
				ctx,
			});

			expect({
				narratives: Arr.map([first, second, third], ({ details }) => details.narrative),
				files: { readFiles: third.details.readFiles, modifiedFiles: third.details.modifiedFiles },
				fedPrior: Arr.map(prompts, (prompt) =>
					Arr.map(Arr.take(narratives, 2), (narrative) => Str.includes(fed(narrative))(prompt)),
				),
			}).toEqual({
				narratives,
				files: { readFiles: ["c.ts", "e.ts"], modifiedFiles: ["a.ts", "b.ts", "d.ts"] },
				fedPrior: [
					[false, false],
					[true, false],
					[false, true],
				],
			});
		}),
	));

afterAll(() =>
	FileSystem.FileSystem.pipe(
		Effect.flatMap((fs) => fs.remove(sessionDir, { recursive: true, force: true })),
		run,
	),
);
