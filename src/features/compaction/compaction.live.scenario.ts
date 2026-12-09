import { type SessionEntry, buildSessionProjection } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type ScenarioFailed, scenario } from "#devtools/driver/index.ts";
import { guideFilesIn, inContext, loadGuides } from "#src/features/loaded/index.ts";
import { stateTemplate } from "#src/features/state-folder/index.ts";
import { denseFiller, guideLines, markerOf, plantInWorktree, restores } from "./guide.fixture.ts";
import { type Compaction, compactionsIn, keptHolds } from "./session.fixture.ts";
import { carriedNote, narrativeCap } from "./summary.ts";

const model = "ultra-a/claude-fable-5-2";

interface Guide {
	readonly path: string;
	readonly marker: string;
}

const jsonOf = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const rootEntries = (run: Run) =>
	run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root.entries));

const compactionCount = (run: Run) => Effect.map(rootEntries(run), (entries) => compactionsIn(entries).length);

const words = Str.split("the quiet river runs past the old stone mill and the long field of wheat", " ");

const plainFiller = Arr.join(
	Arr.makeBy(3000, (index) => words[index % words.length] ?? ""),
	" ",
);

const withoutLists = (summary: string) => Str.split("\n\n<read-files>")(summary)[0] ?? summary;

const rewordingSlack = 1.1;

const report = (run: Run, who: string, compactions: ReadonlyArray<Compaction>) =>
	Effect.gen(function* () {
		yield* Effect.forEach(compactions, ({ summary, details }, index) =>
			run.say(
				`${who} compaction ${String(index + 1)}: prior narrative ${String(index === 0 ? 0 : (compactions[index - 1]?.details.narrative.length ?? 0))} chars from its entry's details, narrative ${String(details.narrative.length)}, summary ${String(summary.length)}${Str.includes(carriedNote)(summary) ? ", carried" : ""}`,
			),
		);
		yield* run.check(
			Arr.every(
				compactions,
				({ summary, details }) => !Str.includes(carriedNote)(summary) && details.narrative.length <= narrativeCap,
			),
			`every ${who} narrative is written by the model and at most ${String(narrativeCap)} characters`,
		);
	});

const readGuide = (run: Run) =>
	Effect.gen(function* () {
		const marker = yield* markerOf("guide-marker");
		const lines = [`marker: ${marker}`, ...guideLines("root")];
		const { seen } = yield* plantInWorktree({ run, name: "scenario-root-guide", lines });

		yield* run.root.prompt("Use the read tool on ~/.pi/agent/principles/scenario-root-guide.md, then reply only ok.");

		return { path: seen, marker };
	});

const projectedLabelLists = (run: Run, entries: ReadonlyArray<SessionEntry>, guide: Guide) =>
	Effect.gen(function* () {
		const principles = yield* guideFilesIn("principle", `${run.home}/.pi/agent/principles`);
		const playbooks = yield* guideFilesIn("playbook", `${run.home}/.pi/agent/playbooks`);
		const index = yield* loadGuides([...principles, ...playbooks]);
		const loaded = inContext({ index, entries: buildSessionProjection([...entries]).entries });

		return Arr.some(loaded, ({ path, state }) => path === guide.path && state === "full");
	});

const quotesGuide = (run: Run, kind: string, guide: Guide) =>
	Effect.gen(function* () {
		const compacted = yield* rootEntries(run);
		const last = compactionsIn(compacted).at(-1);

		const reply = yield* run.root.prompt(
			"Without using any tool, reply with only the line of your scenario-root-guide principle that starts with `marker:`, exactly as your context shows it now.",
		);

		const entries = yield* rootEntries(run);
		const labelled = yield* projectedLabelLists(run, entries, guide);

		yield* run.check(
			last !== undefined &&
				restores({ summary: last.summary, ...guide }) &&
				!keptHolds({ entries, last, text: guide.marker }),
			`the root's ${kind} summary restores ${guide.path} with ${guide.marker}, and no entry pi kept holds it`,
		);
		yield* run.check(
			Option.exists(reply, Str.includes(guide.marker)),
			`after the ${kind} compaction the root quotes ${guide.marker} (it replied ${Option.getOrElse(reply, () => "nothing")})`,
		);
		yield* run.check(labelled, `after the ${kind} compaction the root's context label lists ${guide.path} as full`);
	});

const leafTask = (marker: string, files: ReadonlyArray<string>) => [
	`This is a test of context compaction. Your marker line: ${marker}`,
	`Use the read tool on each of these files, one call per turn, in this order, and write no text between the calls: ${Arr.join(files, ", ")}.`,
	"Each is in your working folder. After the last one, without using any tool, reply with only your marker line, exactly as written above.",
];

const startLeaf = (run: Run, project: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const marker = yield* markerOf("leaf-marker");
		const files = Arr.makeBy(10, (index) => `filler-${String(index + 1)}.txt`);

		yield* Effect.forEach(files, (file, index) =>
			fs.writeFileString(`${project}/${file}`, `${denseFiller({ seed: `f${String(index)}x`, words: 1500 })}\n`),
		);
		yield* run.root.prompt(
			Arr.join(
				[
					"Do these two things, then end your turn without waiting for anything.",
					"1. Use the write tool to create ~/.local/state/pi-agent/demo/work/STATE.md with exactly the line `# Demo`, a blank line, and these lines.",
					Str.trimEnd(stateTemplate),
					`2. Use the delegate tool to start one leaf named reader on the model ${model}. Its task message is the following three lines, copied exactly:`,
					...leafTask(marker, files),
				],
				"\n",
			),
		);

		return marker;
	});

const leafDone = (marker: string) => (entries: ReadonlyArray<SessionEntry>) => {
	const answered = Arr.some(
		entries,
		(entry) =>
			entry.type === "message" &&
			entry.message.role === "assistant" &&
			entry.message.stopReason === "stop" &&
			Option.exists(jsonOf(entry.message.content), Str.includes(marker)),
	);

	return compactionsIn(entries).length >= 3 && answered ? Option.some(entries) : Option.none();
};

const bounded = (run: Run, compactions: ReadonlyArray<Compaction>) =>
	Effect.gen(function* () {
		const [first, , third] = compactions;
		const firstSize = withoutLists(first?.summary ?? "").length;
		const thirdSize = third === undefined ? Infinity : withoutLists(third.summary).length;
		const lastRead = compactions.at(-1)?.details.readFiles ?? [];
		const firstRead = first?.details.readFiles ?? [];

		yield* run.check(
			thirdSize <= firstSize * rewordingSlack,
			`without its file lists, the leaf's third summary is at most ${String(rewordingSlack)} times its first (${String(thirdSize)} against ${String(firstSize)})`,
		);
		yield* run.check(
			Arr.isReadonlyArrayNonEmpty(firstRead) && Arr.every(firstRead, (file) => Arr.contains(lastRead, file)),
			`the leaf's last compaction still lists the files its first one listed (${Arr.join(lastRead, ", ")})`,
		);
	});

const leafCompacts = (run: Run, project: string) =>
	Effect.gen(function* () {
		const marker = yield* startLeaf(run, project);

		const leaf = yield* run.waitFor("the leaf's answer after three compactions", "15 minutes", ({ delegates }) =>
			Arr.findFirst(delegates, ({ entries }) => leafDone(marker)(entries)),
		);

		const compactions = compactionsIn(leaf);
		const last = compactions.at(-1);

		yield* report(run, "leaf", compactions);
		yield* bounded(run, compactions);
		yield* run.check(
			Arr.every(compactions, ({ summary }) => Str.includes("<task>")(summary) && Str.includes(marker)(summary)),
			"every leaf summary carries the task message with its marker line",
		);
		yield* run.check(
			last !== undefined && !keptHolds({ entries: leaf, last, text: marker }),
			"no entry pi kept after the leaf's last compaction holds its marker, so its answer quotes the summary",
		);
	});

interface Feeding {
	readonly round: number;
	readonly before: number;
	readonly turn: number;
}

const feed = (run: Run, { round, before, turn }: Feeding): Effect.Effect<number, ScenarioFailed> =>
	Effect.gen(function* () {
		yield* run.check(
			turn < 8,
			`the root compacts at its threshold within 8 filler prompts in round ${String(round)}`,
		);
		yield* run.root.prompt(
			`Inert filler for a compaction test, round ${String(round)} turn ${String(turn)}. Reply only ok.\n${plainFiller}`,
		);

		const count = yield* compactionCount(run);

		return count > before ? turn + 1 : yield* feed(run, { round, before, turn: turn + 1 });
	});

const quotesState = (
	run: Run,
	{ marker, stateFile, fed }: { readonly marker: string; readonly stateFile: string; readonly fed: number },
) =>
	Effect.gen(function* () {
		const reply = yield* run.root.prompt(
			"Without using any tool, reply with only the marker line of your STATE.md as your context shows it now.",
		);

		const entries = yield* rootEntries(run);
		const last = compactionsIn(entries).at(-1);

		yield* run.check(
			Option.exists(reply, Str.includes(marker)),
			`after ${String(fed)} filler prompts the root compacts and quotes ${marker} (it replied ${Option.getOrElse(reply, () => "nothing")})`,
		);
		yield* run.check(
			last !== undefined &&
				Str.includes(`<state-file path="${stateFile}">`)(last.summary) &&
				Str.includes(marker)(last.summary) &&
				!keptHolds({ entries, last, text: marker }),
			`the root's summary carries ${stateFile} with ${marker}, and no entry pi kept holds it`,
		);

		return compactionsIn(entries);
	});

const rootCompacts = (run: Run, round: number) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const marker = yield* markerOf(`root-marker-${String(round)}`);
		const stateFile = `${run.home}/.local/state/pi-agent/demo/work/STATE.md`;
		const before = yield* compactionCount(run);

		yield* fs.writeFileString(stateFile, `# Demo\nmarker: ${marker}\n\n${stateTemplate}`);

		const fed = yield* feed(run, { round, before, turn: 0 });

		return yield* quotesState(run, { marker, stateFile, fed });
	});

const overflow = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const before = yield* compactionCount(run);

		yield* run.root.prompt(
			`Inert filler for a compaction test. Reply only ok.\n${denseFiller({ seed: "ovx", words: 12_000 })}`,
		);

		const after = yield* compactionCount(run);
		const events = yield* fs.readFileString(`${Str.slice(0, -"/home".length)(run.home)}/root.out.jsonl`);

		yield* run.check(
			after > before && Str.includes(`"type":"compaction_start","reason":"overflow"`)(events),
			"the dense prompt made pi compact for overflow",
		);
	});

const manual = (run: Run) =>
	Effect.gen(function* () {
		yield* run.root.prompt(`Inert filler for a compaction test. Reply only ok.\n${plainFiller}`);
		yield* run.root.prompt(`Inert filler for a compaction test. Reply only ok.\n${plainFiller}`);

		const before = yield* compactionCount(run);

		yield* run.root.compact;

		const after = yield* compactionCount(run);

		yield* run.check(after > before, "the manual compaction wrote a compaction entry");
	});

scenario({
	env: process.env,
	model,
	contextWindow: 40_000,
	play: (run) =>
		Effect.scoped(
			Effect.gen(function* () {
				const project = yield* run.exec(["pwd"]);
				const guide = yield* readGuide(run);

				yield* leafCompacts(run, Str.trim(project.output));
				yield* rootCompacts(run, 1);
				yield* quotesGuide(run, "threshold", guide);

				const compactions = yield* rootCompacts(run, 2);
				const modified = compactions.at(-1)?.details.modifiedFiles ?? [];

				yield* report(run, "root", compactions);
				yield* run.check(
					Arr.some(modified, Str.endsWith("demo/work/STATE.md")),
					`the root's last compaction still lists STATE.md as modified (it lists ${Arr.join(modified, ", ")})`,
				);
				yield* overflow(run);
				yield* quotesGuide(run, "overflow", guide);
				yield* manual(run);
				yield* quotesGuide(run, "manual", guide);
			}),
		),
});
