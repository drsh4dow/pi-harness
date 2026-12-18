import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Asked, type Run, TextPart, Turn, delegatesStarted, scenario, scripted } from "#devtools/driver/index.ts";
import { entryKind } from "#src/features/state-folder/index.ts";

const terminal = "direct-root";

const editPrompt = "Fix the typo in notes.txt.";

const formerEventsPrompt = "Set value to 2 in repo/sample.ts and commit it.";

const sample = "repo/sample.ts";

const commitCommand = 'cd repo && git commit -am "chore: set value to 2"';

const readGuidePrompt = "Read the guide at ";

const guideLine = 'Word each question so "yes" accepts your recommended answer.';

const recordPrompt = "Record the project state in ";

const recoveredPrompt = "Where were we?";

const recoveryMarker = "RECOVERY_MARKER_732";

const localMarker = "LOCAL_SKILL_MARKER_941";

const localSkill = `---\nname: local-check\ndescription: Checking this scratch project.\n---\n\n# Local check\n\n${localMarker}\n`;

const reply = ({ last }: Asked) => {
	if (last === editPrompt) {
		return Turn.Tools({
			calls: [{ name: "edit", input: { path: "notes.txt", edits: [{ oldText: "squirel", newText: "squirrel" }] } }],
		});
	}

	if (last === formerEventsPrompt) {
		return Turn.Tools({
			calls: [{ name: "edit", input: { path: sample, edits: [{ oldText: "value = 1", newText: "value = 2" }] } }],
		});
	}

	if (Str.startsWith("Successfully replaced")(last) && Str.includes(sample)(last)) {
		return Turn.Tools({ calls: [{ name: "bash", input: { command: commitCommand } }] });
	}

	if (Str.startsWith(readGuidePrompt)(last)) {
		return Turn.Tools({ calls: [{ name: "read", input: { path: Str.slice(readGuidePrompt.length)(last) } }] });
	}

	if (Str.startsWith("Successfully replaced")(last)) {
		return Turn.Tools({ calls: [{ name: "read", input: { path: "notes.txt" } }] });
	}

	if (Str.startsWith(recordPrompt)(last)) {
		const folder = Str.slice(recordPrompt.length)(last);
		const content = `## Agreement\n${recoveryMarker}\n\n## Progress\nReady.`;

		return Turn.Tools({
			calls: [
				{ name: "select_work", input: { folder: "recovery/demo", mode: "start" } },
				{ name: "write", input: { path: `${folder}/STATE.md`, content } },
			],
		});
	}

	return Turn.Text({ text: "done" });
};

const model = scripted({ reply });

const lastWith = (text: string) => Arr.findLast(model.asked(), ({ last }) => Str.includes(text)(last));

const Terminal = Schema.Struct({ labels: Schema.Record(Schema.String, Schema.String) });

const decodeTerminal = Schema.decodeOption(Schema.fromJsonString(Terminal));

const stateLabel = (run: Run) =>
	Effect.map(run.exec(["hc", "get", terminal]), ({ output }) =>
		decodeTerminal(output).pipe(
			Option.flatMap(({ labels }) => Option.fromUndefinedOr(labels["pi.state"])),
			Option.filter(Str.isNonEmpty),
		),
	);

const StateEntry = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({ folder: Schema.String }),
});

const decodeStateEntry = Schema.decodeUnknownOption(StateEntry);

const directEdit = Effect.fn("directEdit")(function* (run: Run) {
	yield* run.root.prompt(editPrompt, "1 minute");

	const notes = yield* run.exec(["cat", "notes.txt"]);
	const read = lastWith("a squirrel climbs");
	const entries = yield* run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root.entries));
	const delegates = delegatesStarted(entries).length;
	const states = yield* run.exec(["sh", "-c", 'find "$HOME" . -name STATE.md']);

	yield* run.check(notes.output === "a squirrel climbs\n", `the edit fixed notes.txt (it reads ${notes.output})`);
	yield* run.check(Option.isSome(read), "the root read notes.txt back after its edit");
	yield* run.check(delegates === 0, `the root started no delegate (it started ${String(delegates)})`);
	yield* run.check(states.output === "", `the direct edit made no STATE.md (found ${states.output})`);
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

type Result = (typeof ToolResult.Type)["message"];

const decodeResult = Schema.decodeUnknownOption(ToolResult);

const SampleEdit = Schema.Struct({
	type: Schema.Literal("toolCall"),
	id: Schema.String,
	name: Schema.Literal("edit"),
	arguments: Schema.Struct({ path: Schema.Literal(sample) }),
});

const decodeSampleEdit = Schema.decodeUnknownOption(SampleEdit);

const Commit = Schema.Struct({
	type: Schema.Literal("toolCall"),
	id: Schema.String,
	name: Schema.Literal("bash"),
	arguments: Schema.Struct({ command: Schema.Literal(commitCommand) }),
});

const decodeCommit = Schema.decodeUnknownOption(Commit);

const textOf = ({ content }: Result) =>
	Arr.join(
		Arr.map(content, ({ text }) => text ?? ""),
		"\n",
	);

const resultsIn = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.map(Arr.getSomes(Arr.map(entries, (entry) => decodeResult(entry))), ({ message }) => message);

const toolCallsIn = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.flatMap(entries, (entry) =>
		entry.type === "message" && entry.message.role === "assistant" ? entry.message.content : [],
	);

const resultsOf = (entries: ReadonlyArray<SessionEntry>, calls: ReadonlyArray<{ readonly id: string }>) => {
	const results = resultsIn(entries);

	return Arr.map(calls, ({ id }) => Arr.findFirst(results, ({ toolCallId }) => toolCallId === id));
};

const ranOnce = (results: ReadonlyArray<Option.Option<Result>>) =>
	results.length === 1 &&
	Arr.every(
		results,
		Option.exists(({ isError }) => !isError),
	);

const described = (results: ReadonlyArray<Option.Option<Result>>) =>
	Arr.join(
		Arr.map(results, (result) =>
			Option.match(result, {
				onNone: () => "no result",
				onSome: (found) => `isError ${String(found.isError)}: ${textOf(found)}`,
			}),
		),
		"; ",
	);

const unheldFormerGuideEvents = Effect.fn("unheldFormerGuideEvents")(function* (run: Run) {
	const planted = yield* run.exec([
		"sh",
		"-c",
		String.raw`git init -q repo && cd repo && git config user.name Scenario && git config user.email scenario@example.invalid && printf 'export const value = 1;\n' > sample.ts && git add sample.ts && git commit -qm "chore: plant sample"`,
	]);

	yield* run.check(planted.code === 0, `the scratch repo holds a committed ${sample} (${planted.output})`);
	yield* run.root.prompt(formerEventsPrompt, "1 minute");

	const content = yield* run.exec(["cat", sample]);
	const log = yield* run.exec(["git", "-C", "repo", "log", "--format=%s"]);
	const entries = yield* run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root.entries));
	const calls = toolCallsIn(entries);
	const edits = resultsOf(entries, Arr.getSomes(Arr.map(calls, (call) => decodeSampleEdit(call))));
	const commits = resultsOf(entries, Arr.getSomes(Arr.map(calls, (call) => decodeCommit(call))));
	const held = Arr.filter(resultsIn(entries), (result) => Str.includes("held this call back")(textOf(result)));

	yield* run.say({ sampleEdit: described(edits), commit: described(commits) });
	yield* run.check(ranOnce(edits), `the root's .ts edit ran once and succeeded (${described(edits)})`);
	yield* run.check(ranOnce(commits), `the root's git commit ran once and succeeded (${described(commits)})`);
	yield* run.check(
		content.output === "export const value = 2;\n",
		`the edit set value to 2 in ${sample} (it reads ${content.output})`,
	);
	yield* run.check(
		log.output === "chore: set value to 2\nchore: plant sample\n",
		`the root's commit is in git log (it reads ${log.output})`,
	);
	yield* run.check(held.length === 0, `no call was held back (${Arr.join(Arr.map(held, textOf), "; ")})`);
});

const guideRead = Effect.fn("guideRead")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const guide = `${run.agentDir}/skills/grilling/SKILL.md`;
	const text = yield* fs.readFileString(guide);

	yield* run.check(Str.includes(guideLine)(text), `${guide} holds the line ${guideLine}`);
	yield* run.root.prompt(`${readGuidePrompt}${guide}`, "1 minute");

	const sent = yield* run.waitFor("a request that sends the grilling skill's body", "10 seconds", ({ root }) =>
		Arr.findLast(root.requests, Str.includes(guideLine)),
	);

	yield* run.say({ guideSent: Str.includes(guideLine)(sent) });
});

const skillBodyOf = Str.replace(/^---\n[\s\S]*?\n---\n/u, "");

const explicitSkills = Effect.fn("explicitSkills")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const file = yield* fs.readFileString(`${run.agentDir}/skills/writing-good-commits/SKILL.md`);
	const body = Str.trim(skillBodyOf(file));

	yield* run.root.prompt("/skill:writing-good-commits", "1 minute");

	const hidden = lastWith('<skill name="writing-good-commits"');

	yield* run.check(
		Option.exists(
			hidden,
			({ last, system }) => Str.includes(body)(last) && !Str.includes("\nwriting-good-commits:")(system),
		),
		"/skill:writing-good-commits sends the hidden skill's whole body to the model",
	);

	yield* run.root.prompt("/skill:local-check", "1 minute");

	const local = lastWith('<skill name="local-check"');

	yield* run.check(
		Option.exists(
			local,
			({ last, system }) =>
				Str.includes(localMarker)(last) &&
				Str.includes("\nlocal-check:")(system) &&
				!Str.includes(localMarker)(system),
		),
		"/skill:local-check sends the project skill's body to the model",
	);
});

const recorded = Effect.fn("recorded")(function* (run: Run, folder: string) {
	yield* run.root.prompt(`${recordPrompt}${folder}`, "1 minute");

	const entry = yield* run.waitFor("the root's pi.state entry", "10 seconds", ({ root }) =>
		Arr.findFirst(root.entries, (each) => decodeStateEntry(each)),
	);

	const label = yield* stateLabel(run);

	yield* run.say({ stateEntry: entry.data });
	yield* run.check(
		Option.contains(label, folder),
		`the root's terminal is labelled with ${folder} (it is ${Option.getOrElse(label, () => "unlabelled")})`,
	);
});

const switched = Effect.fn("switched")(function* (run: Run, folder: string) {
	const recording = yield* run.waitFor("the recording session", "10 seconds", ({ root }) => Option.some(root.file));

	yield* run.root.newSession;

	const fresh = yield* stateLabel(run);

	yield* run.check(
		Option.isNone(fresh),
		`a fresh session clears the state label (it is ${Option.getOrElse(fresh, () => "unlabelled")})`,
	);
	yield* explicitSkills(run);
	yield* run.root.switchSession(recording);

	const resumed = yield* stateLabel(run);

	yield* run.check(
		Option.contains(resumed, folder),
		`the resumed session labels its recorded folder ${folder} (it is ${Option.getOrElse(resumed, () => "unlabelled")})`,
	);
});

const compacted = Effect.fn("compacted")(function* (run: Run, folder: string) {
	yield* run.root.compact;
	yield* run.root.prompt(recoveredPrompt, "1 minute");

	const { task } = yield* run.waitFor("the request after the compaction", "10 seconds", () =>
		Arr.findLast(model.asked(), (asked) => asked.last === recoveredPrompt),
	);

	const payload = yield* run.waitFor("the payload after the compaction", "10 seconds", ({ root }) =>
		Arr.findLast(root.requests, Str.includes(recoveredPrompt)),
	);

	const restored = Arr.filter(["<restored-guides>", "<guides-to-reread>", guideLine], (text) =>
		Str.includes(text)(payload),
	);

	yield* run.check(
		Str.includes(`<state-file path="${folder}/STATE.md">`)(task) && Str.includes(recoveryMarker)(task),
		`the compaction summary carries the recorded STATE.md whole (it reads ${Str.slice(0, 600)(task)})`,
	);
	yield* run.check(
		restored.length === 0,
		`the request restores no guide, the grilling skill included (it holds ${Arr.join(restored, ", ")})`,
	);
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	rootEnv: { HC_TERMINAL_ID: terminal },
	settings: { compaction: { enabled: false, reserveTokens: 16_384, keepRecentTokens: 100 } },
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = `${run.home}/.local/state/pi-agent/recovery/demo`;
			const opened = yield* run.exec(["hc", "run", "--bg", "--no-parent", "--name", terminal, "sleep", "infinity"]);
			const planted = yield* run.exec(["sh", "-c", String.raw`printf 'a squirel climbs\n' > notes.txt && pwd`]);
			const project = Str.trim(planted.output);

			yield* run.check(opened.code === 0, `hc opens the root's terminal (${opened.output})`);
			yield* fs.makeDirectory(`${project}/.pi/skills/local-check`, { recursive: true });
			yield* fs.writeFileString(`${project}/.pi/skills/local-check/SKILL.md`, localSkill);
			yield* directEdit(run);
			yield* unheldFormerGuideEvents(run);
			yield* guideRead(run);
			yield* recorded(run, folder);
			yield* switched(run, folder);
			yield* compacted(run, folder);
		}),
});
