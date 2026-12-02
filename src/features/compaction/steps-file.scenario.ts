import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scenario } from "#tools/driver/index.ts";
import { compactionsIn, keptHolds } from "./session.fixture.ts";

const model = "ultra-a/claude-fable-5-2";

const jsonOf = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const denseFiller = (seed: string) =>
	Arr.join(
		Arr.makeBy(1500, (index) => `${seed}${index.toString(36)}`),
		" ",
	);

const ownerTask = (marker: string, files: ReadonlyArray<string>) => [
	"This is a test of context compaction. Build nothing, load no guide, and start no delegate.",
	`1. Use the write tool to create your steps file, the path your <work> block names, with exactly these two lines: \`## Steps\` and \`- [ ] ${marker}\`.`,
	`2. Use the read tool on each of these files, one call per turn, in this order, and write no text between the calls: ${Arr.join(files, ", ")}. Each is in your working folder.`,
	"3. After the last one, without using any tool, reply with only the open line of your steps file, exactly as your context shows it now.",
];

const answered = (marker: string) => (entries: ReadonlyArray<SessionEntry>) =>
	Arr.some(
		entries,
		(entry) =>
			entry.type === "message" &&
			entry.message.role === "assistant" &&
			entry.message.stopReason === "stop" &&
			Option.exists(jsonOf(entry.message.content), Str.includes(marker)),
	);

scenario({
	env: process.env,
	model,
	contextWindow: 40_000,
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const pwd = yield* run.exec(["pwd"]);
			const project = Str.trim(pwd.output);
			const seed = yield* Random.nextIntBetween(1_000_000_000, 9_000_000_000);
			const marker = `steps-marker-${seed.toString(36)}`;
			const files = Arr.makeBy(8, (index) => `filler-${String(index + 1)}.txt`);

			yield* Effect.forEach(
				files,
				(file, index) => fs.writeFileString(`${project}/${file}`, `${denseFiller(`f${String(index)}x`)}\n`),
				{ concurrency: 1 },
			);
			yield* run.root.prompt(
				Arr.join(
					[
						`Use the delegate tool to start one owner named stepper on the model ${model}, with design \`yours\` and the goal "Prove an owner's compaction carries its steps file". Its task message is the following lines, copied exactly. Then end your turn without waiting for anything.`,
						...ownerTask(marker, files),
					],
					"\n",
				),
			);

			const owner = yield* run.waitFor("the owner's answer after a compaction", "15 minutes", ({ delegates }) =>
				Arr.findFirst(delegates, ({ entries }) =>
					Arr.isReadonlyArrayNonEmpty(compactionsIn(entries)) && answered(marker)(entries)
						? Option.some(entries)
						: Option.none(),
				),
			);

			const compactions = compactionsIn(owner);
			const last = compactions.at(-1);

			const found = /<steps-file path="(?<path>[^"]+)">\n(?<body>[\s\S]*?)\n<\/steps-file>/u.exec(
				last?.summary ?? "",
			);

			const path = found?.groups?.["path"] ?? "none";
			const body = found?.groups?.["body"] ?? "";

			yield* run.say(`the owner compacted ${String(compactions.length)} times`);
			yield* run.check(
				Str.endsWith(".steps.md")(path) && Str.includes(`- [ ] ${marker}`)(body),
				`the owner's last summary carries its steps file ${path} with the line - [ ] ${marker} (it holds ${body})`,
			);
			yield* run.check(
				last !== undefined &&
					Str.indexOf("<task>")(last.summary).pipe(Option.getOrElse(() => -1)) <
						Str.indexOf("<steps-file")(last.summary).pipe(Option.getOrElse(() => -1)),
				"the steps file follows the task message",
			);
			yield* run.check(
				last !== undefined &&
					!keptHolds({
						entries: Arr.filter(owner, (entry) => entry.type !== "compaction" || entry.id === last.id),
						last,
						text: `- [ ] ${marker}`,
					}),
				"no message pi kept after the owner's last compaction holds its steps line, so its answer quotes the summary",
			);
		}),
});
