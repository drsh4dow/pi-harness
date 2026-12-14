import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Call, type Run, TextPart, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import { stateTemplate } from "#src/features/state-folder/index.ts";

const prompt = "Write the batch in";
const report = "changed on disk, so the call went through, but the file breaks its rules";
const capFolder = "~/.local/state/pi-agent/attribution/cap";
const capPrompt = "Write an oversized STATE.md with a heredoc.";
const countPrompt = "Count the bytes of the oversized STATE.md.";

const heredoc = Arr.join(
	[
		`mkdir -p ${capFolder} && cat > ${capFolder}/STATE.md <<EOF`,
		"# State",
		"",
		Str.trimEnd(stateTemplate),
		String.raw`$(head -c 25000 /dev/zero | tr '\0' x)`,
		"EOF",
	],
	"\n",
);

const batch = (folder: string): ReadonlyArray<Call> => [
	{ name: "write", input: { path: `${folder}/STATE.md`, content: "# batch\n" } },
	{ name: "write", input: { path: `${folder}/facts.md`, content: "# Facts\n" } },
	{ name: "bash", input: { command: `sleep 0.5; cat ${folder}/facts.md` } },
	{ name: "read", input: { path: `${folder}/STATE.md` } },
];

const folderIn = (task: string) =>
	Option.fromNullishOr(new RegExp(`${prompt} (?<folder>/\\S+)`, "u").exec(task)?.groups?.["folder"]);

const bash = (command: string) => Turn.Tools({ calls: [{ name: "bash", input: { command } }] });

const model = scripted({
	reply: ({ last }) => {
		if (Str.includes(capPrompt)(last)) {
			return bash(heredoc);
		}

		if (Str.includes(countPrompt)(last)) {
			return bash(`wc -c ${capFolder}/STATE.md`);
		}

		return Option.match(folderIn(last), {
			onNone: () => Turn.Text({ text: "done" }),
			onSome: (folder) => Turn.Tools({ calls: batch(folder) }),
		});
	},
});

const ToolUse = Schema.Struct({
	type: Schema.Literal("toolCall"),
	id: Schema.String,
	name: Schema.String,
	arguments: Schema.Unknown,
});

const ToolResult = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({
		role: Schema.Literal("toolResult"),
		toolCallId: Schema.String,
		isError: Schema.Boolean,
		content: Schema.Array(TextPart),
	}),
});

const decodeUse = Schema.decodeUnknownOption(ToolUse);
const decodeResult = Schema.decodeUnknownOption(ToolResult);
const encodeArgs = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

interface Ran {
	readonly call: string;
	readonly isError: boolean;
	readonly text: string;
}

const ranIn = (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<Ran> => {
	const uses = Arr.flatMap(entries, (entry) =>
		entry.type === "message" && entry.message.role === "assistant"
			? Arr.getSomes(Arr.map(entry.message.content, (part) => decodeUse(part)))
			: [],
	);

	const results = Arr.getSomes(Arr.map(entries, (entry) => decodeResult(entry)));

	return Arr.getSomes(
		Arr.map(uses, (use) =>
			Option.map(
				Arr.findFirst(results, ({ message }) => message.toolCallId === use.id),
				({ message }) => ({
					call: `${use.name} ${Option.getOrElse(encodeArgs(use.arguments), () => "?")}`,
					isError: message.isError,
					text: Arr.join(
						Arr.map(message.content, (part) => part.text ?? ""),
						"\n",
					),
				}),
			),
		),
	);
};

const judged = Effect.fn("judged")(function* (run: Run, ran: ReadonlyArray<Ran>) {
	const [stateWrite, ...siblings] = ran;

	for (const each of ran) {
		yield* run.say({ call: each.call, isError: each.isError, report: Str.includes(report)(each.text) });
	}

	yield* run.check(
		stateWrite !== undefined && stateWrite.isError && Str.includes(report)(stateWrite.text),
		`the STATE.md write is an error carrying the format report (${stateWrite?.call ?? "no call"})`,
	);

	for (const sibling of siblings) {
		yield* run.check(
			!sibling.isError && !Str.includes(report)(sibling.text),
			`the sibling ${sibling.call} is not an error and carries no report (isError ${String(sibling.isError)})`,
		);
	}
});

const ranWith = (entries: ReadonlyArray<SessionEntry>, marker: string) =>
	Arr.findFirst(ranIn(entries), ({ call }) => Str.includes(marker)(call));

const described = ({ call, isError, text }: Ran) => ({
	call: Str.slice(0, 300)(call),
	isError,
	text: Str.slice(0, 600)(text),
});

const oversizedState = Effect.fn("oversizedState")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(capPrompt, "1 minute");

	const write = yield* run.waitFor("the heredoc's result", "10 seconds", ({ root }) => ranWith(root.entries, "<<EOF"));
	const info = yield* fs.stat(`${run.home}/.local/state/pi-agent/attribution/cap/STATE.md`);
	const bytes = Number(info.size);

	yield* run.say(described(write));
	yield* run.check(bytes > 24_000, `the heredoc wrote STATE.md past the cap (it is ${String(bytes)} bytes)`);
	yield* run.check(
		write.isError && Str.includes("24,000")(write.text) && Str.includes("decisions.tsv")(write.text),
		`the heredoc's result is an error naming 24,000 and decisions.tsv (isError ${String(write.isError)})`,
	);

	yield* run.root.prompt(countPrompt, "1 minute");

	const read = yield* run.waitFor("the count's result", "10 seconds", ({ root }) => ranWith(root.entries, "wc -c"));

	yield* run.say(described(read));
	yield* run.check(
		!read.isError && Str.includes(String(bytes))(read.text),
		`reading the oversized STATE.md comes back as it was, with its ${String(bytes)} bytes (isError ${String(read.isError)})`,
	);
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = `${run.home}/.local/state/pi-agent/attribution/batch`;

			yield* fs.makeDirectory(folder, { recursive: true });
			yield* fs.writeFileString(`${folder}/STATE.md`, `# batch\n\n${stateTemplate}`);
			yield* run.root.prompt(`${prompt} ${folder}`, "1 minute");

			const ran = yield* run.waitFor("the four calls' results", "30 seconds", ({ root }) => {
				const found = ranIn(root.entries);

				return found.length === 4 ? Option.some(found) : Option.none();
			});

			yield* judged(run, ran);
			yield* oversizedState(run);
		}),
});
