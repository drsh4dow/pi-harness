import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type Sessions, scenario, scripted, Turn } from "#devtools/driver/index.ts";
import { terminalNameOf } from "#src/client/terminals/index.ts";
import { entryKind } from "#src/features/owned-work/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { installShim, linesOf, readLines, spawnFramesIn, spawnsOf } from "./frames.fixture.ts";

const token = "TOKEN-ZQ7V4K";

const goal = "Prove that antigravity leaves run as child pi over ACP";

const fact = "Agy leaf scenario fact F3K8: the build command is make all.";

const readerRule = "Agy leaf scenario reader rule R5M2: edit nothing.";

const state = "~/.local/state/pi-agent/agy-leaf/work";

const writer = "agy writer";

const reader = "agy reader";

const control = "claude control";

const writerAnswer = "WRITER-DONE";

const readerAnswer = "READER-DONE";

const controlAnswer = "CONTROL-DONE";

const principle = "prove-it-works";

const writerTask = Arr.join(
	[
		`Remember this token for later in this conversation: ${token}.`,
		"Then make exactly these two tool calls, in order:",
		"1. Read the file guide-copy.md in your working folder with your file-reading tool.",
		"2. Run the shell command: echo writer-ran",
		`Then reply with exactly one line: ${writerAnswer}`,
	],
	"\n",
);

const readerTask = `Use no tool at all. Reply with exactly one line: ${readerAnswer}`;

const controlTask = "Reply with the single word control-done.";

const recallTask =
	"Without using any tool, reply with only the token you were asked to remember earlier in this conversation.";

const start = "Start the agy leaves.";

const continueWriter = "Continue the writer.";

const delegate = (input: Schema.JsonObject) => ({ name: "delegate", input });

const startTurn = Turn.Tools({
	calls: [
		delegate({ name: writer, role: "leaf", model: "antigravity/gemini-4-neon", goal, state, message: writerTask }),
		delegate({ name: reader, instructionsFile: "reader.md", goal, state, message: readerTask }),
		delegate({ name: control, role: "leaf", model: "ultra-a/claude-fable-5-2", goal, state, message: controlTask }),
	],
});

const refIn = (last: string) =>
	Option.filter(Option.fromNullishOr(/continues "(?<ref>[^"]+)"/u.exec(last)?.groups?.["ref"]), () =>
		Str.startsWith(continueWriter)(last),
	);

const rootTurn = (last: string) =>
	last === start
		? startTurn
		: Option.match(refIn(last), {
				onNone: () => Turn.Text({ text: "noted" }),
				onSome: (ref) => Turn.Tools({ calls: [delegate({ continues: ref, message: recallTask })] }),
			});

const model = scripted({
	reply: ({ agent, last }) => (agent === "root" ? rootTurn(last) : Turn.Text({ text: controlAnswer })),
});

const Started = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({
		type: Schema.Literal("delegate-started"),
		handle: Schema.String,
		name: Schema.String,
		child_session_id: Schema.String,
	}),
});

const Outcome = Schema.Struct({
	status: Schema.String,
	text: Schema.optionalKey(Schema.String),
	answer: Schema.optionalKey(Schema.String),
});

const Settled = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({
		type: Schema.Literal("job-settled"),
		handle: Schema.String,
		outcome: Outcome,
		exit_code: Schema.NullOr(Schema.Finite).pipe(Schema.optionalKey),
	}),
});

const decodeStarted = Schema.decodeUnknownOption(Started);

const decodeSettled = Schema.decodeUnknownOption(Settled);

interface Launch {
	readonly name: string;
	readonly session: string;
	readonly dir: string;
	readonly settled: (typeof Settled.Type)["data"];
}

const parentOf = Str.replace(/\/[^/]*$/u, "");

const launchesOf = ({ root, delegates }: Sessions): ReadonlyArray<Launch> => {
	const entries: ReadonlyArray<SessionEntry> = root.entries;
	const settled = Arr.getSomes(Arr.map(entries, (entry) => decodeSettled(entry)));
	const started = Arr.getSomes(Arr.map(entries, (entry) => decodeStarted(entry)));

	return Arr.getSomes(
		Arr.map(started, ({ data }) =>
			Option.all({
				settled: Arr.findFirst(settled, (done) => done.data.handle === data.handle),
				child: Arr.findFirst(delegates, ({ id }) => id === data.child_session_id),
			}).pipe(
				Option.map(({ settled: done, child }) => ({
					name: data.name,
					session: data.child_session_id,
					dir: parentOf(child.file),
					settled: done.data,
				})),
			),
		),
	);
};

const named = (launches: ReadonlyArray<Launch>, name: string) => Arr.filter(launches, (launch) => launch.name === name);

const settledAll = (run: Run, wanted: Readonly<Record<string, number>>) =>
	run.waitFor(`settles of ${Arr.join(Rec.keys(wanted), ", ")}`, "20 minutes", (sessions) => {
		const launches = launchesOf(sessions);
		const counted = Arr.every(Rec.toEntries(wanted), ([name, count]) => named(launches, name).length >= count);

		return counted ? Option.some(launches) : Option.none();
	});

const only = (launches: ReadonlyArray<Launch>, name: string) =>
	Option.getOrThrowWith(Arr.head(named(launches, name)), () => new Error(`no settled launch of ${name}`));

const logOf = ({ dir, session }: Launch) => `${dir}/${session}.agy.log`;

const spawnPattern = /^(?<pid>\d+) acp --agent (?<agent>\S+) --add-dir \S+ --log-file (?<log>\S+)$/u;

const Spawn = Schema.Struct({ pid: Schema.String, agent: Schema.String, log: Schema.String });

type Spawn = typeof Spawn.Type;

const decodeSpawn = Schema.decodeUnknownOption(Spawn);

const Request = Schema.Struct({
	method: Schema.String,
	params: Schema.Struct({ sessionId: Schema.optionalKey(Schema.String) }),
});

const Opened = Schema.Struct({ result: Schema.Struct({ sessionId: Schema.String }) });

const decodeRequest = Schema.decodeUnknownOption(Schema.fromJsonString(Request));

const decodeOpened = Schema.decodeUnknownOption(Schema.fromJsonString(Opened));

const framesOfSpawn = Effect.fn("framesOfSpawn")(function* (run: Run, { pid }: Spawn) {
	const out = yield* spawnFramesIn(run, pid, "out.jsonl");
	const inbound = yield* spawnFramesIn(run, pid, "in.jsonl");
	const env = yield* spawnFramesIn(run, pid, "env");
	const requests = Arr.getSomes(Arr.map(out, (line) => decodeRequest(line)));
	const opened = Arr.getSomes(Arr.map(inbound, (line) => decodeOpened(line)));
	const toolCalls = Arr.filter(inbound, Str.includes(`"sessionUpdate":"tool_call"`)).length;

	return {
		pid,
		env,
		methods: Arr.map(requests, ({ method, params }) => `${method} ${params.sessionId ?? ""}`),
		opened: Arr.map(opened, ({ result }) => result.sessionId),
		loaded: Arr.getSomes(
			Arr.map(requests, ({ method, params }) =>
				method === "session/load" ? Option.fromUndefinedOr(params.sessionId) : Option.none(),
			),
		),
		toolCalls,
	};
});

const plant = Effect.fn("plant")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const { output } = yield* run.exec(["pwd", "-P"]);
	const project = Str.trim(output);
	const work = `${run.home}/.local/state/pi-agent/agy-leaf/work`;
	const guide = yield* fs.readFileString(`${run.agentDir}/principles/${principle}.md`);

	yield* run.exec(["git", "init", "-q"]);
	yield* fs.makeDirectory(work, { recursive: true });
	yield* fs.writeFileString(`${work}/facts.md`, `${fact}\n`);
	yield* fs.writeFileString(`${project}/guide-copy.md`, guide);
	yield* fs.writeFileString(
		`${project}/reader.md`,
		`---\nrole: leaf\nmodel: review\nreadonly: true\n---\n\n${readerRule}\n`,
	);
});

const eventsFileOf = (run: Run) => `${run.home}/hc-events.jsonl`;

const followEvents = (run: Run) =>
	run.exec(["sh", "-c", `setsid -f hc events --json >'${eventsFileOf(run)}' 2>&1 </dev/null`]);

const EventData = Schema.Struct({
	name: Schema.NullOr(Schema.String).pipe(Schema.optionalKey),
	labels: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optionalKey),
});

const HcEvent = Schema.Struct({
	params: Schema.Struct({ terminal: Schema.String, type: Schema.String, data: EventData }),
});

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(HcEvent));

const contextLabels = Effect.fn("contextLabels")(function* (run: Run) {
	const lines = yield* readLines(eventsFileOf(run));
	const events = Arr.getSomes(Arr.map(lines, (line) => decodeEvent(line)));

	const names = new Map(
		Arr.flatMap(events, ({ params }): Array<[string, string]> =>
			params.type === "created" && Predicate.isString(params.data.name) ? [[params.terminal, params.data.name]] : [],
		),
	);

	return (name: string) =>
		Arr.flatMap(events, ({ params }) => {
			const value = params.data.labels?.["pi.context"];

			return params.type === "labels" &&
				names.get(params.terminal) === terminalNameOf(name) &&
				Predicate.isString(value)
				? [{ terminal: params.terminal, value }]
				: [];
		});
});

const scanScript = String.raw`for p in /proc/[0-9]*; do tr '\0' '\n' <"$p/environ" 2>/dev/null | grep -qx "HOME=$1" || continue; echo "$p $(tr '\0' ' ' <"$p/cmdline" 2>/dev/null)"; done`;

const agyOfRun = (run: Run) =>
	Effect.map(run.exec(["sh", "-c", scanScript, "sh", run.home]), ({ output }) =>
		Arr.filter(linesOf(output), Str.includes("agy acp ")),
	);

const agyLeftOf = Effect.fn("agyLeftOf")(function* (run: Run) {
	const gone = Effect.map(agyOfRun(run), Arr.isReadonlyArrayEmpty);

	yield* Effect.ignore(eventually(gone, "10 seconds"));

	return yield* agyOfRun(run);
});

const claim = (ok: boolean, said: string) => ({ ok, said });

const agentsOf = (spawns: ReadonlyArray<Spawn>) =>
	Arr.join(
		Arr.map(spawns, ({ agent }) => agent),
		", ",
	);

const envClaim = ({ pid, env }: { readonly pid: string; readonly env: ReadonlyArray<string> }) =>
	claim(
		Arr.contains(env, "PI_OWNED_WORK_ROLE=leaf") &&
			Arr.some(env, Str.startsWith("PI_OWNED_WORK_BRIEF=")) &&
			Arr.some(env, Str.startsWith("HC_TERMINAL_ID=")) &&
			!Arr.some(env, (line) => Str.startsWith("PI_OWNED_WORK_SOCK=")(line) || Str.startsWith("ANTIGRAVITY_")(line)),
		`agy ${pid} got PI_OWNED_WORK_ROLE=leaf, a brief and its terminal, and no PI_OWNED_WORK_SOCK or ANTIGRAVITY_ variable (${Arr.join(env, ", ")})`,
	);

const spawnsOfLeaves = Effect.fn("spawnsOfLeaves")(function* (run: Run, launches: ReadonlyArray<Launch>) {
	const lines = yield* spawnsOf(run);
	const acp = Arr.filter(lines, Str.includes(" acp "));
	const parsed = Arr.getSomes(Arr.map(acp, (line) => decodeSpawn(spawnPattern.exec(line)?.groups)));
	const writerLog = logOf(only(launches, writer));
	const readerLog = logOf(only(launches, reader));
	const ofWriter = Arr.filter(parsed, ({ log }) => log === writerLog);
	const ofReader = Arr.filter(parsed, ({ log }) => log === readerLog);
	const writerFrames = yield* Effect.forEach(ofWriter, (spawn) => framesOfSpawn(run, spawn));
	const readerFrames = yield* Effect.forEach(ofReader, (spawn) => framesOfSpawn(run, spawn));

	yield* run.say({ spawns: lines });
	yield* run.say({ writerFrames, readerFrames });

	const claims = [
		claim(
			ofWriter.length === 2 && Arr.every(ofWriter, ({ agent }) => agent === "pi-leaf"),
			`a: the writable leaf started agy acp --agent pi-leaf --log-file ${writerLog} twice, once per run (it started ${agentsOf(ofWriter)})`,
		),
		claim(
			ofReader.length === 1 && Arr.every(ofReader, ({ agent }) => agent === "pi-read-only"),
			`a: the read-only leaf started agy acp --agent pi-read-only --log-file ${readerLog} once (it started ${agentsOf(ofReader)})`,
		),
		claim(
			acp.length === 3 && parsed.length === acp.length,
			`a: the run started only the leaves' agy acp, each with --log-file, and none for the Claude leaf (${String(acp.length)} acp starts, ${String(parsed.length)} with a log file)`,
		),
		...Arr.map([...writerFrames, ...readerFrames], envClaim),
	];

	return { claims, writerFrames, readerFrames };
});

const Row = Schema.Struct({ type: Schema.String, content: Schema.String });

const decodeRow = Schema.decodeUnknownOption(Schema.fromJsonString(Row));

const sessionStartOf = Effect.fn("sessionStartOf")(function* (run: Run, conversation: string) {
	const file = `${run.home}/.gemini/antigravity-cli/brain/${conversation}/.system_generated/logs/transcript_full.jsonl`;
	const lines = yield* readLines(file);
	const rows = Arr.getSomes(Arr.map(lines, (line) => decodeRow(line)));

	return { file, first: Arr.findFirst(rows, ({ type }) => type === "SYSTEM_MESSAGE") };
});

const excerpt = (text: string, around: string) => {
	const found = Option.getOrElse(Str.indexOf(around)(text), () => 0);
	const at = Math.max(0, found - 200);

	return Str.slice(at, at + 600)(text);
};

interface Briefed {
	readonly name: string;
	readonly conversation: string;
	readonly extra: ReadonlyArray<string>;
}

const sessionStartClaims = Effect.fn("sessionStartClaims")(function* (
	run: Run,
	{ name, conversation, extra }: Briefed,
) {
	const { file, first } = yield* sessionStartOf(run, conversation);

	const prompt = Option.getOrElse(
		Option.map(first, ({ content }) => content),
		() => "",
	);

	const holds = [`The user's goal: ${goal}`, fact, "You are a leaf.", ...extra];
	const missing = Arr.filter(holds, (line) => !Str.includes(line)(prompt));
	const rootOnly = Arr.filter(["ow-spawn", "<delegation>"], (line) => Str.includes(line)(prompt));

	yield* run.say({
		[`${name} SessionStart transcript`]: file,
		head: Str.slice(0, 400)(prompt),
		work: excerpt(prompt, "The user's goal"),
	});

	return [
		claim(
			Option.isSome(first) && Arr.isReadonlyArrayEmpty(missing),
			`b: agy's transcript ${file} holds a SYSTEM_MESSAGE with the leaf role, the goal and the brief's facts (missing: ${Arr.join(missing, "; ")})`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(rootOnly),
			`b: the ${name} SessionStart prompt holds no root-only delegation text (found: ${Arr.join(rootOnly, ", ")})`,
		),
	];
});

const answerClaims = Effect.fn("answerClaims")(function* (run: Run, launch: Launch, expected: string) {
	const { outcome, exit_code: code } = launch.settled;
	const file = `${launch.dir}/${launch.session}.answer.md`;
	const kept = yield* readLines(file);

	yield* run.say({ [launch.name]: launch.settled, [`${launch.session}.answer.md`]: kept });

	return [
		claim(code === 0, `c: the ${launch.name} pi exited 0 (it exited ${String(code)})`),
		claim(
			outcome.status === "done" && Str.includes(expected)(outcome.text ?? "") && outcome.answer === file,
			`d: ${launch.name} settled done with "${expected}" and answer file ${file} (${outcome.status}, "${outcome.text ?? ""}", ${outcome.answer ?? "no file"})`,
		),
		claim(Arr.some(kept, Str.includes(expected)), `d: ${file} holds "${expected}"`),
	];
});

const labelClaims = Effect.fn("labelClaims")(function* (run: Run, readerToolCalls: number) {
	const labelsOf = yield* contextLabels(run);
	const set = (name: string) => Arr.filter(labelsOf(name), ({ value }) => Str.isNonEmpty(value));
	const written = { control: labelsOf(control), reader: labelsOf(reader), writer: labelsOf(writer) };

	yield* run.say({ "pi.context label events": written });

	return [
		claim(
			Arr.isReadonlyArrayNonEmpty(set(control)),
			`f: loaded set pi.context on the Claude leaf's terminal, so the event log sees loaded's writes (${String(set(control).length)} set)`,
		),
		claim(
			readerToolCalls === 0 && Arr.isReadonlyArrayEmpty(written.reader),
			`f: the antigravity leaf that ran no tool got no pi.context label at all, so loaded wrote none (${String(readerToolCalls)} tool calls, ${String(written.reader.length)} label events)`,
		),
		claim(
			Arr.some(set(writer), ({ value }) => Str.includes(`"name":"${principle}"`)(value)),
			`f: agy-plugin's PostToolUse hook set pi.context on the writable leaf's terminal, naming the ${principle} it read (${String(set(writer).length)} set)`,
		),
	];
});

const reportLog = Effect.fn("reportLog")(function* (run: Run, launch: Launch) {
	const lines = yield* readLines(logOf(launch));

	yield* run.say({
		[`g: ${logOf(launch)}`]: `${String(lines.length)} lines, first: ${Arr.join(Arr.take(lines, 15), "\n")}`,
	});
});

type Frames = Option.Option<Effect.Success<ReturnType<typeof framesOfSpawn>>>;

const conversationOf = (frames: Frames) =>
	Option.getOrElse(
		Option.flatMap(frames, ({ opened }) => Arr.head(opened)),
		() => "none",
	);

interface Resumed {
	readonly first: Option.Option<Launch>;
	readonly second: Option.Option<Launch>;
	readonly opening: Frames;
	readonly resuming: Frames;
}

const resumeClaims = ({ first, second, opening, resuming }: Resumed) => {
	const conversation = conversationOf(opening);
	const sessions = Arr.map(Arr.getSomes([first, second]), ({ session }) => session);

	const loaded = Option.getOrElse(
		Option.map(resuming, ({ loaded: ids }) => ids),
		() => [],
	);

	const sameSession = Option.exists(Option.all([first, second]), ([one, two]) => one.session === two.session);
	const opened = Option.exists(opening, ({ methods }) => Arr.some(methods, Str.startsWith("session/new")));
	const reopened = Option.exists(resuming, ({ methods }) => Arr.some(methods, Str.startsWith("session/new")));

	return [
		claim(sameSession, `e: the continuation ran in the writer's own pi session (${Arr.join(sessions, ", ")})`),
		claim(
			opened && !reopened && Arr.contains(loaded, conversation),
			`e: the first agy got session/new and answered ${conversation}, the second got session/load ${Arr.join(loaded, ", ")} and no session/new`,
		),
	];
};

const settleRound = Effect.fn("settleRound")(function* (
	run: Run,
	{ prompt, wanted }: { readonly prompt: string; readonly wanted: Readonly<Record<string, number>> },
) {
	yield* run.root.prompt(prompt, "2 minutes");

	const launches = yield* settledAll(run, wanted);
	const left = yield* agyLeftOf(run);

	yield* run.say({ [`agy acp processes of this run after ${prompt}`]: left });

	return {
		launches,
		claim: claim(
			Arr.isReadonlyArrayEmpty(left),
			`c: no agy acp process with this run's HOME remains after "${prompt}" settled (left: ${Arr.join(left, "; ")})`,
		),
	};
});

const play = Effect.fn("play")(function* (run: Run) {
	yield* installShim(run);
	yield* plant(run);
	yield* followEvents(run);

	const firstRound = yield* settleRound(run, { prompt: start, wanted: { [writer]: 1, [reader]: 1, [control]: 1 } });
	const ref = only(firstRound.launches, writer).settled.handle;

	const answers = yield* Effect.forEach(
		[
			{ launch: only(firstRound.launches, writer), expected: writerAnswer },
			{ launch: only(firstRound.launches, reader), expected: readerAnswer },
			{ launch: only(firstRound.launches, control), expected: controlAnswer },
		],
		({ launch, expected }) => answerClaims(run, launch, expected),
	);

	yield* reportLog(run, only(firstRound.launches, writer));
	yield* reportLog(run, only(firstRound.launches, reader));

	const secondRound = yield* settleRound(run, {
		prompt: `${continueWriter} continues "${ref}"`,
		wanted: { [writer]: 2 },
	});

	const { launches } = secondRound;
	const [first, second] = [Arr.get(named(launches, writer), 0), Arr.get(named(launches, writer), 1)];
	const spawned = yield* spawnsOfLeaves(run, launches);
	const opening = Arr.get(spawned.writerFrames, 0);
	const readerFrames = Arr.head(spawned.readerFrames);

	const readerTools = Option.getOrElse(
		Option.map(readerFrames, ({ toolCalls }) => toolCalls),
		() => -1,
	);

	const recalled = yield* Effect.forEach(Option.toArray(second), (launch) => answerClaims(run, launch, token));

	const claims = [
		firstRound.claim,
		secondRound.claim,
		...spawned.claims,
		...(yield* sessionStartClaims(run, { name: writer, conversation: conversationOf(opening), extra: [] })),
		...(yield* sessionStartClaims(run, {
			name: reader,
			conversation: conversationOf(readerFrames),
			extra: [readerRule],
		})),
		...Arr.flatten(answers),
		...Arr.flatten(recalled),
		...(yield* labelClaims(run, readerTools)),
		...resumeClaims({ first, second, opening, resuming: Arr.get(spawned.writerFrames, 1) }),
	];

	yield* reportLog(run, only(launches, writer));
	yield* Effect.forEach(claims, ({ ok, said }) => run.say(`${ok ? "holds" : "FAILS"} ${said}`));
	yield* Effect.forEach(claims, ({ ok, said }) => run.check(ok, said));
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play,
});
