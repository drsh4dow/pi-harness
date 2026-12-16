import { contentText } from "@earendil-works/pi-ai";
import { type FileEntry, parseSessionEntries } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Call, type Run, Turn, claudePrimaryPrompt, scenario, scripted } from "#devtools/driver/index.ts";
import { entryKind } from "./index.ts";

const terminal = "pickup-root";
const folder = "project/work";
const missing = "project/missing";
const question = "Should the CSV include archived rows?";
const amendment = "Exclude archived rows from all exports. Leave the start date open.";
const stale = "Include archived rows. The old check passed.";
const unrelated = "UNRELATED_PROJECT_5197";

const commands = new Map<string, Call>();

const leaks: Array<string> = [];

const model = scripted({
	reply: ({ last, tools, turn }, body) => {
		if (Str.includes(unrelated)(body)) {
			leaks.push(String(turn));
		}

		if (tools.length === 0) {
			return Turn.Failure({
				status: 400,
				body: { type: "error", error: { type: "invalid_request_error", message: "narrative unavailable" } },
				headers: {},
			});
		}

		const call = commands.get(last);

		if (call !== undefined) {
			return Turn.Tools({ calls: [call] });
		}

		return Turn.Text({ text: last === "Plan the CSV export." ? question : "Noted." });
	},
});

const call = Effect.fn("call")(function* (pi: Run["root"], prompt: string, tool: Call) {
	commands.set(prompt, tool);
	yield* pi.prompt(prompt, "1 minute");

	return Arr.last(model.asked()).pipe(
		Option.map(({ last }) => last),
		Option.getOrElse(() => ""),
	);
});

const select = (mode: "start" | "resume", work = folder): Call => ({
	name: "select_work",
	input: { folder: work, mode },
});

const Terminal = Schema.Struct({ labels: Schema.Record(Schema.String, Schema.String) });
const decodeTerminal = Schema.decodeEffect(Schema.fromJsonString(Terminal));
const state = Schema.decodeUnknownOption(Schema.Struct({ folder: Schema.String }));

const label = Effect.fn("label")(function* (run: Run, expected: string) {
	const { output } = yield* run.exec(["hc", "get", terminal]);
	const { labels } = yield* decodeTerminal(output);
	const seen = labels["pi.state"] ?? "";

	yield* run.check(seen === expected, `expected pi.state '${expected}', got '${seen}'`);
});

const selected = Effect.fn("selected")(function* (run: Run, entries: ReadonlyArray<FileEntry>, expected: string) {
	const markers = Arr.flatMap(entries, (entry) =>
		entry.type === "custom" && entry.customType === entryKind ? [entry.data] : [],
	);

	const [first] = markers;
	const matches = markers.length === 1 && Option.exists(state(first), (data) => data.folder === expected);

	yield* run.check(
		expected === "" ? markers.length === 0 : matches,
		`expected only '${expected}' in ${entryKind}, found ${String(markers.length)} entries`,
	);
	yield* label(run, expected);
});

const results = (entries: ReadonlyArray<FileEntry>) =>
	Arr.flatMap(entries, (entry) =>
		entry.type === "message" && entry.message.role === "toolResult" ? [entry.message] : [],
	);

const create = Effect.fn("create")(function* (run: Run, absolute: string) {
	const fs = yield* FileSystem.FileSystem;
	const pi = yield* run.spawn({ name: "author", providers: {} });
	const entries = Effect.map(fs.readFileString(pi.session.file), parseSessionEntries);
	const path = `${absolute}/STATE.md`;
	const started = yield* call(pi, "Start the export project.", select("start"));
	const initial = yield* entries;

	yield* run.check(Str.includes(absolute)(started), `start returns ${absolute}, got ${started}`);
	yield* run.check(!(yield* fs.exists(path)), "start leaves STATE.md absent");
	yield* selected(run, initial, absolute);
	yield* pi.prompt("Plan the CSV export.");
	yield* pi.prompt("yes");
	yield* pi.prompt(amendment);

	const messages = yield* entries;

	const exchange = Arr.flatMap(messages, (entry) => {
		if (entry.type !== "message" || (entry.message.role !== "user" && entry.message.role !== "assistant")) {
			return [];
		}

		const text = contentText(entry.message.content);

		return Arr.contains([question, "yes", amendment], text) ? [`${entry.id}: ${text}`] : [];
	});

	yield* run.check(exchange.length === 3, "the session holds the question, answer and amendment");

	const agreement = `## Agreement\nSession ${pi.session.id}\n${Arr.join(exchange, "\n")}\n\n`;
	const content = `${agreement}## Progress\nCheck pending.\n`;

	yield* call(pi, "Record the exchange.", { name: "write", input: { path, content } });

	const before = yield* fs.readFileString(path);

	yield* run.check(before === content, "write recorded the original exchange");
	yield* call(pi, "Update only progress.", {
		name: "edit",
		input: { path, edits: [{ oldText: "Check pending.", newText: stale }] },
	});

	const after = yield* fs.readFileString(path);
	const written = yield* entries;
	const failed = Arr.some(results(written), (result) => result.isError);

	yield* run.check(
		after === Str.replace("Check pending.", stale)(before),
		"editing Progress preserved every Agreement byte",
	);
	yield* run.check(!failed, "start, write and edit succeeded without a format error");
	yield* selected(run, written, absolute);

	return after;
});

const session = (run: Run) => run.waitFor("the primary's session", "10 seconds", ({ root }) => Option.some(root));

const resume = Effect.fn("resume")(function* (run: Run, work: typeof folder | typeof missing, expected: string) {
	const result = yield* call(run.root, `Resume ${work}.`, select("resume", work));
	const { entries, id } = yield* session(run);
	const last = Arr.last(results(entries));
	const request = Arr.last(model.asked());
	const expectedPrompt = yield* claudePrimaryPrompt(run.agentDir);

	yield* run.check(
		Option.exists(request, ({ system }) => system === expectedPrompt),
		`resuming ${id} keeps the primary prompt`,
	);

	yield* run.check(
		Arr.some(model.asked(), ({ tools }) => Arr.contains(tools, "select_work")),
		"the primary offers select_work",
	);
	yield* run.check(
		Option.exists(last, (message) => message.toolName === "select_work" && message.isError === (work === missing)),
		`only a missing record fails resume: ${result}`,
	);
	yield* selected(run, entries, expected);

	return result;
});

const compact = Effect.fn("compact")(function* (run: Run, record: string) {
	const expectedPrompt = yield* claudePrimaryPrompt(run.agentDir);

	for (const prompt of ["What changed?", "What is still open?"]) {
		yield* run.root.compact;

		const summary = Arr.last(model.asked());

		yield* run.check(
			Option.exists(summary, ({ tools }) => tools.length === 0),
			"the scripted provider rejected the narrative request",
		);
		yield* run.root.prompt(prompt);

		const next = Arr.last(model.asked());
		const { id } = yield* session(run);

		yield* run.check(
			Option.exists(next, ({ system }) => system === expectedPrompt),
			`compacting ${id} keeps the primary prompt`,
		);

		yield* run.check(
			Option.exists(next, ({ task, last }) => last === prompt && Str.includes(record)(task)),
			"the next request carries the amendment and stale Progress verbatim",
		);
	}
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	rootEnv: { HC_TERMINAL_ID: terminal },
	settings: { compaction: { enabled: false, reserveTokens: 16_384, keepRecentTokens: 1 } },
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const base = `${run.home}/.local/state/pi-agent`;
			const absolute = `${base}/${folder}`;
			const path = `${absolute}/STATE.md`;
			const opened = yield* run.exec(["hc", "run", "--bg", "--no-parent", "--name", terminal, "sleep", "infinity"]);

			yield* run.check(opened.code === 0, `hc opens the primary's terminal: ${opened.output}`);
			yield* fs.makeDirectory(`${base}/foreign/work`, { recursive: true });
			yield* fs.writeFileString(`${base}/foreign/work/STATE.md`, unrelated);
			yield* resume(run, missing, "");

			const record = yield* Effect.scoped(create(run, absolute));
			const before = yield* fs.stat(path);
			const text = yield* resume(run, folder, absolute);

			yield* run.check(
				Arr.every(Str.split(record, "\n"), (line) => Str.includes(line)(text)),
				`resume returns the record: ${text}`,
			);
			yield* resume(run, missing, absolute);
			yield* run.check(!(yield* fs.exists(`${base}/${missing}/STATE.md`)), "failed resume wrote no record");
			yield* compact(run, record);

			const other = `${base}/project/other/STATE.md`;

			yield* call(run.root, "Write a different record.", {
				name: "write",
				input: { path: other, content: "Other project notes." },
			});

			const read = yield* call(run.root, "Read the other record.", { name: "read", input: { path: other } });
			const picked = yield* session(run);

			yield* run.check(
				Str.includes("Other project notes.")(read),
				"the incidental write and read reached a different record",
			);
			yield* run.check(
				Arr.some(picked.requests, Str.includes(amendment)) && !Arr.some(picked.requests, Str.includes(unrelated)),
				"the primary's requests include the amendment but never the foreign record",
			);
			yield* selected(run, picked.entries, absolute);
			yield* run.root.newSession;
			yield* label(run, "");

			const ow = yield* call(run.root, "Resume through ow.", {
				name: "bash",
				input: { command: `ow select_work --folder ${folder} --mode resume` },
			});

			yield* run.check(Str.includes(amendment)(ow), `ow returns the same amendment: ${ow}`);
			yield* label(run, absolute);
			yield* run.root.newSession;
			yield* label(run, "");
			yield* run.root.switchSession(picked.file);
			yield* label(run, absolute);

			const after = yield* fs.stat(path);

			yield* run.check(
				Equal.equals(before.mtime, after.mtime) && (yield* fs.readFileString(path)) === record,
				"read-only pickup left STATE.md untouched",
			);
			yield* run.check(leaks.length === 0, `foreign record reached the provider on turns: ${Arr.join(leaks, ", ")}`);
		}),
});
