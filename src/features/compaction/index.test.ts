import { expect, test } from "bun:test";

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
	readA,
	record,
	reply,
	rootEnv,
	sessionWithTask,
	task,
} from "./session.fixture.ts";

const scratch = scratchFolder("compaction-test");

const project = `${scratch}/.local/state/pi-agent/test`;

const anchorRows = [
	{
		name: "a root carries the STATE.md of the state folder it selected",
		env: rootEnv,
		folder: Option.some({ path: `${project}/work`, state: Option.some("# Goal\nShip the parser.") }),
		anchor: `<state-file path="${project}/work/STATE.md">\n# Goal\nShip the parser.\n</state-file>\n\n`,
	},
	{
		name: "a delegate carries its task message",
		env: delegateEnv,
		folder: Option.none(),
		anchor: `<task>\n${task}\n</task>\n\n`,
	},
	{ name: "a root without a state folder carries no anchor", env: rootEnv, folder: Option.none(), anchor: "" },
	{
		name: "a root whose STATE.md is missing reports the gap",
		env: rootEnv,
		folder: Option.some({ path: `${project}/empty`, state: Option.none<string>() }),
		anchor: `Cannot carry ${project}/empty/STATE.md: file missing. Recover the agreement from the original exchange or ask before relying on this summary.\n\n`,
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
				env: { ...row.env, HOME: scratch },
				event: eventFor({ session, fileOps: readA }),
				ctx: answering(reply({ text: "Narrative." })).ctx,
			});

			expect(summary).toBe(`Narrative.\n\n${row.anchor}<read-files>\nsrc/a.ts\n</read-files>`);
		}),
	),
);

test.each(["error", "stop"] as const)(
	"switching work requires recovery without the previous narrative (stop reason: %s)",
	(stopReason) =>
		run(
			Effect.gen(function* () {
				const session = sessionWithTask();
				const env = { ...rootEnv, HOME: scratch };
				const fs = yield* FileSystem.FileSystem;

				session.appendCustomEntry(entryKind, { folder: `${project}/first` });

				const first = yield* compact({
					env,
					event: eventFor({ session, fileOps: readA }),
					ctx: answering(reply({ text: "ALPHA_ONLY" })).ctx,
				});

				record({ session, entry: first });
				yield* fs.makeDirectory(`${project}/second`, { recursive: true });
				yield* fs.writeFileString(`${project}/second/STATE.md`, "## Agreement\nUse CSV.");
				session.appendCustomEntry(entryKind, { folder: `${project}/second` });

				const { prompts, ctx } = answering(reply({ text: "BETA_ONLY", stopReason }));
				const second = yield* compact({ env, event: eventFor({ session, fileOps: ops({}) }), ctx });

				expect(Arr.join(prompts, "")).not.toContain("ALPHA_ONLY");
				expect(second.summary).not.toContain("ALPHA_ONLY");
				expect(second.summary).toContain("Use CSV.");
				expect(second.summary).toContain("Recover session-wide instructions");

				record({ session, entry: second });

				const third = yield* compact({
					env,
					event: eventFor({ session, fileOps: ops({}) }),
					ctx: answering(reply({ text: "", stopReason: "error" })).ctx,
				});

				expect(third.summary).toContain("Recover session-wide instructions");
				expect(third.summary).not.toContain("ALPHA_ONLY");
				expect(third.summary).not.toContain("src/a.ts");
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
	{ reason, who: "an ACP worker", env: delegateEnv },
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

test("long file histories keep whole recent paths in context and the full inventory in the session", () =>
	run(
		Effect.gen(function* () {
			const session = sessionWithTask();
			const paths = Arr.makeBy(700, (index) => `src/old/${String(index)}/component.ts`);
			const written = Arr.map(paths, (path) => `${path}x`);
			const { ctx } = answering(reply({ text: "Before." }), reply({ text: "Now." }));

			const step = (fileOps: ReturnType<typeof ops>) =>
				compact({ env: delegateEnv, event: eventFor({ session, fileOps }), ctx });

			const entry = yield* step(ops({ read: paths, written }));

			record({ session, entry });

			const oversized = Str.padEnd(6001, "x")("oversized/");

			const { summary, details } = yield* step(
				ops({ read: [oversized, "src/old/699/component.ts"], edited: ["z/new.ts"] }),
			);

			expect(summary.length).toBeLessThan(12_500);
			expect(summary).toContain(task);
			expect(summary).toContain("\nsrc/old/699/component.ts\n");
			expect(summary).toContain("\nz/new.ts\n");
			expect(summary).not.toContain("oversized/");
			expect(summary).toContain("paths omitted:");
			expect(details.readFiles).toHaveLength(701);
			expect(details.readFiles).toContain(oversized);
			expect(details.modifiedFiles).toHaveLength(701);
		}),
	));

const fed = (narrative: string) => `<previous-narrative>\n${narrative}\n</previous-narrative>`;

test("three compactions keep all paths by most recent batch and feed each narrative, alone, to the next", () =>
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
				files: { readFiles: ["e.ts", "c.ts"], modifiedFiles: ["a.ts", "b.ts", "d.ts"] },
				fedPrior: [
					[false, false],
					[true, false],
					[false, true],
				],
			});
		}),
	));
