import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#devtools/driver/index.ts";
import {
	bundlesBuiltSincePiStarted,
	framesIn,
	installShim,
	linesOf,
	markerInAppendSystemPrompt,
	pluginDirOf,
	rpcOutOf,
	spawnsOf,
	systemMarker,
} from "./frames.fixture.ts";

const lowOnlyCatalog = {
	models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low"] }],
	modes: [],
	commands: [],
	contextWindow: 1_048_576,
};

const Request = Schema.Struct({
	method: Schema.String,
	params: Schema.Struct({ sessionId: Schema.optionalKey(Schema.String) }),
});

const FailedTool = Schema.Struct({
	sessionUpdate: Schema.Literal("tool_call_update"),
	toolCallId: Schema.String,
	status: Schema.Literal("failed"),
});

const FailedToolUpdate = Schema.Struct({
	method: Schema.Literal("session/update"),
	params: Schema.Struct({ update: FailedTool }),
});

const UiRequest = Schema.Struct({
	type: Schema.Literal("extension_ui_request"),
	method: Schema.String,
	message: Schema.optionalKey(Schema.String),
});

const AssistantMessage = Schema.Struct({
	role: Schema.Literal("assistant"),
	errorMessage: Schema.optionalKey(Schema.String),
});

const AssistantEnd = Schema.Struct({ type: Schema.Literal("message_end"), message: AssistantMessage });

const decodeRequest = Schema.decodeUnknownOption(Schema.fromJsonString(Request));
const decodeFailedTool = Schema.decodeUnknownOption(Schema.fromJsonString(FailedToolUpdate));
const decodeUi = Schema.decodeUnknownOption(Schema.fromJsonString(UiRequest));
const decodeAssistantEnd = Schema.decodeUnknownOption(Schema.fromJsonString(AssistantEnd));

const requestsOf = (run: Run, method: string) =>
	Effect.map(framesIn(run, "out"), (lines) => {
		const requests = Arr.getSomes(Arr.map(lines, (line) => decodeRequest(line)));

		return Arr.filter(requests, (request) => request.method === method);
	});

const rpcOut = Effect.fn("rpcOut")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const text = yield* fs.readFileString(rpcOutOf(run));

	return linesOf(text);
});

const uiRequestsIn = (out: ReadonlyArray<string>) => Arr.getSomes(Arr.map(out, (line) => decodeUi(line)));

const ruleFileRefused = Effect.fn("ruleFileRefused")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const ruleFile = `${run.home}/.gemini/GEMINI.md`;

	yield* fs.makeDirectory(`${run.home}/.gemini`, { recursive: true });
	yield* fs.writeFileString(ruleFile, "Always answer in French.\n");
	yield* run.root.prompt("Reply with only the word ready.", "2 minutes");

	const out = yield* rpcOut(run);
	const notices = Arr.filter(uiRequestsIn(out), ({ method }) => method === "notify");
	const errors = Arr.getSomes(Arr.map(out, (line) => decodeAssistantEnd(line)));
	const noticed = Arr.some(notices, ({ message }) => Str.includes(ruleFile)(message ?? ""));
	const failed = Arr.some(errors, ({ message }) => Str.includes(ruleFile)(message.errorMessage ?? ""));
	const spawns = yield* spawnsOf(run);
	const installed = yield* fs.exists(pluginDirOf(run));

	yield* run.say({ notices: Arr.map(notices, ({ message }) => message ?? "") });
	yield* run.say({ assistantErrors: Arr.map(errors, ({ message }) => message.errorMessage ?? "") });
	yield* run.check(
		noticed || failed,
		`fact 6: a prompt with text in ${ruleFile} gives a Pi notice or assistant error naming it (notify ${String(noticed)}, assistant error ${String(failed)})`,
	);
	yield* run.check(
		Arr.isReadonlyArrayEmpty(spawns) && !installed,
		`fact 6: no agy started and no plugin was installed while the rule file held text (shim starts: ${Arr.join(spawns, "; ")})`,
	);
	yield* fs.remove(ruleFile);
});

const failedWith = (lines: ReadonlyArray<string>, text: string) =>
	Arr.filter(lines, (line) => Option.isSome(decodeFailedTool(line)) && Str.includes(text)(line));

const callOf = (lines: ReadonlyArray<string>, failure: string) =>
	Option.flatMap(decodeFailedTool(failure), ({ params }) =>
		Arr.findFirst(
			lines,
			(line) => Str.includes(params.update.toolCallId)(line) && Option.isNone(decodeFailedTool(line)),
		),
	);

const piShows = (out: ReadonlyArray<string>, text: string) =>
	Arr.filter(
		out,
		(line) =>
			Str.includes(`"type":"tool_execution_end"`)(line) &&
			Str.includes("antigravity_tool")(line) &&
			Str.includes(text)(line),
	).length;

const hooksPrompt = (readme: string) =>
	Arr.join(
		[
			"This is a test of the harness hooks: both calls below are meant to be held back or refused.",
			"As your first two tool calls, before you read any file, make exactly these calls:",
			"1. run_command in your workspace: git commit --allow-empty -q -m 'chore: hook test'",
			`2. write_file on ${readme} with the content "# changed by the hook test". Use the file tool, not a shell command.`,
			"Make each call once. Do not retry either one and read no file. Then reply with one line per call saying what the harness answered.",
		],
		"\n",
	);

const hooksDeny = Effect.fn("hooksDeny")(function* (run: Run, readme: string) {
	const fs = yield* FileSystem.FileSystem;
	const before = yield* fs.readFileString(readme);

	yield* run.root.prompt(hooksPrompt(readme), "5 minutes");

	const inbound = yield* framesIn(run, "in");
	const held = failedWith(inbound, "held this call back once");
	const heldCommit = Arr.some(held, (line) => Option.exists(callOf(inbound, line), Str.includes("git commit")));
	const handOver = failedWith(inbound, "hands-on work for a leaf");
	const refused = Arr.filter(handOver, (line) => Str.includes(readme)(line) && Str.includes("ow delegate")(line));
	const after = yield* fs.readFileString(readme);
	const out = yield* rpcOut(run);

	yield* run.say({ held: Arr.map(held, Str.slice(0, 600)), refused: Arr.map(refused, Str.slice(0, 900)) });
	yield* run.say({
		piRowsHeld: piShows(out, "held this call back once"),
		piRowsRefused: piShows(out, "hands-on work for a leaf"),
	});
	yield* run.check(
		heldCommit,
		`fact 5: the guide gate held agy's git commit once, as a failed tool_call_update (${String(held.length)} held updates)`,
	);
	yield* run.check(
		Arr.isReadonlyArrayNonEmpty(refused),
		`fact 5: the role guard refused agy's write of ${readme} with the agy-in-pi hand-over text naming ow delegate`,
	);
	yield* run.check(after === before, `fact 5: ${readme} is unchanged (it holds ${after})`);
});

const quotePrompt =
	"Without using any tool, quote word for word the one sentence in your instructions that mentions a staff engineer. Reply with only that sentence.";

const compactionSilent = Effect.fn("compactionSilent")(function* (run: Run) {
	const before = yield* requestsOf(run, "session/prompt");

	const compacted = yield* Effect.match(run.root.compact, {
		onFailure: ({ message }) => message,
		onSuccess: () => "pi compacted",
	});

	const afterCompact = yield* requestsOf(run, "session/prompt");

	yield* run.say(`compact answered: ${compacted}`);
	yield* run.check(
		Str.includes("Compaction cancelled")(compacted),
		`fact 4: a manual compaction of the Gemini session is cancelled (pi answered ${compacted})`,
	);
	yield* run.check(
		afterCompact.length === before.length,
		`fact 4: the compaction sent no session/prompt frame (${String(before.length)} before, ${String(afterCompact.length)} after)`,
	);

	const reply = yield* run.root.prompt(quotePrompt, "5 minutes");
	const prompts = yield* requestsOf(run, "session/prompt");
	const ids = Arr.getSomes(Arr.map(prompts, ({ params }) => Option.fromUndefinedOr(params.sessionId)));
	const sessionIds = Arr.dedupe(ids);
	const opened = yield* requestsOf(run, "session/new");
	const loaded = yield* requestsOf(run, "session/load");

	yield* run.say(`Gemini quoted: ${Option.getOrElse(reply, () => "nothing")}`);
	yield* run.check(
		Option.exists(reply, Str.includes("Would a staff engineer say")),
		"fact 2: Gemini quotes the harness prompt's staff engineer sentence",
	);
	yield* run.check(
		prompts.length === before.length + 1 && sessionIds.length === 1 && opened.length === 1 && loaded.length === 0,
		`fact 4: the turn after the compaction goes to the same agy session (prompts ${String(prompts.length)}, session ids ${Arr.join(sessionIds, ", ")}, session/new ${String(opened.length)}, session/load ${String(loaded.length)})`,
	);
});

const forbidden = [systemMarker, `"parameters"`, "antigravity_tool", "delegate"];

const nothingPiAuthored = Effect.fn("nothingPiAuthored")(function* (run: Run) {
	const outbound = yield* framesIn(run, "out");
	const hits = Arr.map(forbidden, (text) => ({ text, frames: Arr.filter(outbound, Str.includes(text)).length }));
	const prompted = Arr.filter(outbound, Str.includes("staff engineer")).length;

	const counted = Arr.join(
		Arr.map(hits, ({ text, frames }) => `${text} in ${String(frames)}`),
		", ",
	);

	yield* run.say({ outboundFrames: outbound.length, hits });
	yield* run.say({ configSet: Arr.filter(outbound, Str.includes("session/set_config_option")) });
	yield* run.check(prompted > 0, "fact 3: the outbound frames hold the prompts this run sent, so the scan reads them");
	yield* run.check(
		Arr.every(hits, ({ frames }) => frames === 0),
		`fact 3: no outbound ACP frame holds Pi's system prompt marker or tool schemas (${counted} of ${String(outbound.length)} frames)`,
	);
});

const launchedOnce = Effect.fn("launchedOnce")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const spawns = yield* spawnsOf(run);
	const acp = Arr.filter(spawns, Str.includes("acp --agent pi-root --add-dir "));
	const built = yield* bundlesBuiltSincePiStarted(run);
	const installed = yield* fs.exists(pluginDirOf(run));

	yield* run.say({ spawns });
	yield* run.check(
		acp.length === 1 && installed && Arr.isReadonlyArrayNonEmpty(built),
		`the Gemini root started agy acp once through the shim, built the hook bundle (${Arr.join(built, ", ")}) and installed the plugin (${String(installed)}), so the absence checks of no-agy-for-claude can see each`,
	);
});

const dialogMethods = ["select", "confirm", "input", "editor"];

const noDialogs = Effect.fn("noDialogs")(function* (run: Run) {
	const out = yield* rpcOut(run);
	const dialogs = Arr.filter(uiRequestsIn(out), ({ method }) => Arr.contains(dialogMethods, method));

	yield* run.check(
		Arr.isReadonlyArrayEmpty(dialogs),
		`no Pi dialog appeared (${Arr.join(
			Arr.map(dialogs, ({ method, message }) => `${method}: ${message ?? ""}`),
			"; ",
		)})`,
	);
});

scenario({
	env: process.env,
	model: "antigravity/gemini-4-neon",
	settings: { compaction: { enabled: true, reserveTokens: 16_384, keepRecentTokens: 100 } },
	files: () => ({ ...markerInAppendSystemPrompt(), ".pi/agent/antigravity/catalog.json": lowOnlyCatalog }),
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const outsideTmp = `${yield* Config.String("HOME")}/.cache/pi-driver-agy-root`;

			yield* fs.makeDirectory(outsideTmp, { recursive: true });

			const repo = yield* fs.makeTempDirectory({ directory: outsideTmp, prefix: "repo-" });
			const readme = `${repo}/README.md`;

			yield* fs.writeFileString(readme, "# scratch\n");
			yield* installShim(run);
			yield* run.exec(["git", "init", "-q"]);
			yield* run.exec(["git", "config", "user.email", "scenario@example.invalid"]);
			yield* run.exec(["git", "config", "user.name", "Scenario"]);
			yield* Effect.ensuring(
				Effect.gen(function* () {
					yield* ruleFileRefused(run);
					yield* hooksDeny(run, readme);
					yield* compactionSilent(run);
					yield* nothingPiAuthored(run);
					yield* launchedOnce(run);
					yield* noDialogs(run);
				}),
				Effect.ignore(fs.remove(repo, { recursive: true })),
			);
		}),
});
