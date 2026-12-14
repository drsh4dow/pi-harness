import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import type * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import { type Conversation, conversationOf, toolUses, transcriptOf } from "#src/features/agy/acp.fixture.ts";
import {
	type Spawn,
	agyLeft,
	geminiDirOfRun,
	installShim,
	processesOf,
	readLines,
	spawnsOf,
	startedIn,
	treeHash,
	unitsLeft,
	unitsOf,
} from "#src/features/agy/agy.fixture.ts";
import { type Launch, modelsOf, named, only, settledAll } from "#src/features/agy/launch.fixture.ts";
import { linesOf } from "#src/primitives/text.ts";
import { followEvents, hcEvents } from "./hc-events.fixture.ts";

const acpModel = "antigravity/gemini-4-neon";

const token = "TOKEN-ZQ7V4K";

const projectRule = "Agy worker scenario F3K8: the build command is make all.";

const privateNote = "Do not inherit PARENT-9GX2.";

const readerRule = "Agy worker scenario reader rule R5M2: edit nothing.";

const writer = "agy writer";

const reader = "agy reader";

const control = "claude control";

const answers = { [writer]: "WRITER-DONE", [reader]: "READER-DONE", [control]: "CONTROL-DONE" };

const principle = "prove-it-works";

const writerTask = Arr.join(
	[
		`Remember this token for later in this conversation: ${token}.`,
		"Make exactly these tool calls in your working folder, in order, one per step, and no other tool call:",
		"1. write_file: create notes.txt holding exactly three lines: alpha, bravo, charlie.",
		"2. edit_file with one edit: replace bravo with BRAVO.",
		"3. One edit_file call with two edits: replace alpha with ALPHA, and charlie with CHARLIE.",
		"4. read_file: read guide-copy.md.",
		"5. run_command: echo writer-ran",
		`Then reply with exactly one line: ${answers[writer]}`,
	],
	"\n",
);

const readerTask = `Use no tool. Reply with exactly one line: ${answers[reader]}`;

const recallTask = "Use no tool. Reply with only the token you were asked to remember earlier in this conversation.";

const start = "Start the agy workers.";

const continueWriter = "Continue the writer.";

const delegate = (input: Schema.JsonObject) => ({ name: "delegate", input });

const startTurn = Turn.Tools({
	calls: [
		delegate({ name: writer, model: acpModel, message: writerTask }),
		delegate({ name: reader, instructionsFile: "reader.md", message: readerTask }),
		delegate({ name: control, model: "ultra-a/claude-fable-5-2", message: "Reply." }),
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
	reply: ({ task, last }) => (task === "Reply." ? Turn.Text({ text: answers[control] }) : rootTurn(last)),
});

const claim = (ok: boolean, said: string) => ({ ok, said });

type Claim = ReturnType<typeof claim>;

const listed = (values: ReadonlyArray<string>) => (Arr.isReadonlyArrayEmpty(values) ? "none" : Arr.join(values, "; "));

const plant = Effect.fn("plant")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const { output } = yield* run.exec(["pwd", "-P"]);
	const project = Str.trim(output);
	const work = `${run.home}/.local/state/pi-agent/agy-worker/work`;

	yield* run.exec(["git", "init", "-q"]);
	yield* fs.makeDirectory(work, { recursive: true });
	yield* fs.writeFileString(`${work}/facts.md`, `${privateNote}\n`);
	yield* fs.writeFileString(`${project}/AGENTS.md`, `${projectRule}\n`);
	yield* fs.copyFile(`${run.agentDir}/principles/${principle}.md`, `${project}/guide-copy.md`);
	yield* fs.writeFileString(`${project}/reader.md`, `---\nmodel: neon\nreadonly: true\n---\n\n${readerRule}\n`);

	return project;
});

const argsOf = (run: Run, launch: Launch, agent: string) =>
	`acp --gemini-dir ${geminiDirOfRun(run)} --dangerously-skip-permissions --agent ${agent} --add-dir ${run.home}/.cache/pi-agent/agy/skill-mask --log-file ${launch.logFile}`;

const envClaim = ({ pid, env }: Spawn) =>
	claim(
		Arr.contains(env, "PI_OWNED_WORK_ROLE=worker") &&
			Arr.contains(env, "PI_OWNED_WORK_LEVEL=2") &&
			Arr.some(env, Str.startsWith("PI_OWNED_WORK_SLICE=")) &&
			Arr.some(env, (line) => /^PI_OWNED_WORK_SOCK=.+\/pi-ow-\d+\.sock$/u.test(line)) &&
			Arr.some(env, Str.startsWith("PI_OWNED_WORK_BRIEF=")) &&
			Arr.some(env, Str.startsWith("HC_TERMINAL_ID=")) &&
			!Arr.some(env, Str.startsWith("ANTIGRAVITY_")),
		`agy ${pid} got a level 2 worker identity, socket, brief and its terminal, and no ANTIGRAVITY_ variable (${listed(env)})`,
	);

interface Started {
	readonly writer: ReadonlyArray<Spawn>;
	readonly reader: ReadonlyArray<Spawn>;
	readonly control: ReadonlyArray<Spawn>;
	readonly root: ReadonlyArray<Spawn>;
}

const spawnClaims = (
	run: Run,
	{
		spawns,
		hook,
		started,
		launches,
	}: { spawns: ReadonlyArray<Spawn>; hook: string; started: Started; launches: ReadonlyArray<Launch> },
): ReadonlyArray<Claim> => {
	const writerArgs = argsOf(run, only(writer)(launches), "pi-worker");
	const readerArgs = argsOf(run, only(reader)(launches), "pi-read-only");
	const acp = Arr.filter(spawns, ({ args }) => Str.startsWith("acp ")(args));
	const argsIn = (found: ReadonlyArray<Spawn>) => listed(Arr.map(found, ({ args }) => args));

	return [
		claim(
			started.writer.length === 2 && Arr.every(started.writer, ({ args }) => args === writerArgs),
			`the writable worker's pi started \`agy ${writerArgs}\` once per run, twice (it started ${argsIn(started.writer)})`,
		),
		claim(
			started.reader.length === 1 && Arr.every(started.reader, ({ args }) => args === readerArgs),
			`the read-only worker's pi started \`agy ${readerArgs}\` once (it started ${argsIn(started.reader)})`,
		),
		claim(
			acp.length === started.writer.length + started.reader.length,
			`only the two ACP workers' pis started agy acp (${String(acp.length)} acp starts)`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(started.control),
			`the Claude worker started no agy at all (it started ${argsIn(started.control)})`,
		),
		claim(
			Arr.isReadonlyArrayNonEmpty(started.root) && Arr.every(started.root, ({ args }) => args === "usage --json"),
			`the root ran agy only for the usage --json preflight, never acp (it ran ${argsIn(started.root)})`,
		),
		claim(
			Arr.every(acp, (spawn) => spawn.hook === hook),
			`agy-hook on each agy acp's PATH resolves to this worktree's ${hook} (${listed(Arr.map(acp, (spawn) => spawn.hook))})`,
		),
		...Arr.map(acp, envClaim),
	];
};

const sessionStartClaim = Effect.fn("sessionStartClaim")(function* (
	run: Run,
	name: typeof writer | typeof reader,
	conversation: string,
) {
	const { file, system, user } = yield* transcriptOf(run, conversation);
	const prompt = Arr.join(system, "\n");
	const input = Arr.join(user, "\n");
	const writable = name === writer;
	const assignment = writable ? writerTask : readerTask;

	const wanted = [
		"You're my engineering partner.",
		projectRule,
		"ow wait",
		"ow watch",
		writable ? "ow delegate" : readerRule,
	];

	const missing = Arr.filter(wanted, (line) => !Str.includes(line)(prompt));

	const unwanted = Arr.filter(
		["--role", "Your steps file:", assignment, writable ? readerRule : "ow delegate"],
		(line) => Str.includes(line)(prompt),
	);

	yield* run.say({ [`${name} SessionStart`]: file, missing, unwanted });

	return claim(
		Arr.isReadonlyArrayEmpty(missing) &&
			Arr.isReadonlyArrayEmpty(unwanted) &&
			Str.includes(assignment)(input) &&
			!Str.includes(privateNote)(prompt + input),
		`${file} has the ${name}'s assignment as user input, project and personal instructions, the right ow commands and no private notes`,
	);
});

const writerClaims = Effect.fn("writerClaims")(function* (run: Run, project: string, conversation: string) {
	const fs = yield* FileSystem.FileSystem;
	const { file, toolCalls } = yield* transcriptOf(run, conversation);
	const used = toolUses({ calls: toolCalls, file: "notes.txt", guide: "guide-copy.md" });
	const notes = yield* fs.readFileString(`${project}/notes.txt`).pipe(Effect.orElseSucceed(() => "missing"));

	yield* run.say({
		"writer tool calls": Arr.map(toolCalls, ({ name }) => name),
		used,
		notes,
	});

	return [
		claim(
			Arr.every(Rec.values(used), (seen) => seen),
			`${file} records write_file, a single-edit and a two-edit edit_file on notes.txt, read_file of guide-copy.md and run_command echo writer-ran`,
		),
		claim(
			Arr.join(linesOf(notes), ",") === "ALPHA,BRAVO,CHARLIE",
			`notes.txt holds ALPHA, BRAVO and CHARLIE, one per line (it holds ${notes})`,
		),
	];
});

const labelClaims = Effect.fn("labelClaims")(function* (
	run: Run,
	{
		labelsOf,
		readerTools,
	}: { labelsOf: Effect.Success<ReturnType<typeof hcEvents>>["labelsOf"]; readerTools: number },
) {
	const set = (name: string) => Arr.filter(labelsOf(name), ({ value }) => Str.isNonEmpty(value));

	yield* run.say({
		"pi.context": { [writer]: labelsOf(writer), [reader]: labelsOf(reader), [control]: labelsOf(control) },
	});

	return [
		claim(
			Arr.isReadonlyArrayNonEmpty(set(control)),
			`loaded set pi.context on the Claude worker's terminal, so the event log sees label writes (${String(set(control).length)} set)`,
		),
		claim(
			readerTools === 0 && Arr.isReadonlyArrayEmpty(labelsOf(reader)),
			`the ACP reader ran no tool and got no pi.context label, so loaded wrote none for antigravity (${String(readerTools)} tool calls, ${String(labelsOf(reader).length)} labels)`,
		),
		claim(
			Arr.some(set(writer), ({ value }) => Str.includes(`"name":"${principle}"`)(value)),
			`agy-hook's PostToolUse set pi.context on the writer's terminal, naming the ${principle} it read (${String(set(writer).length)} set)`,
		),
	];
});

const resumeClaims = Effect.fn("resumeClaims")(function* (
	run: Run,
	{ runs, opening, resuming }: { runs: ReadonlyArray<Launch>; opening: Conversation; resuming: Conversation },
) {
	const [first, second] = runs;
	const conversation = Option.getOrElse(Arr.head(opening.opened), () => "none");
	const logFile = first?.logFile ?? "none";
	const logLines = yield* readLines(logFile);
	const loads = Arr.filter(logLines, Str.includes("ACP Request received: session/"));

	yield* run.say({
		"first agy": [...opening.methods, ...opening.opened],
		"second agy": [...resuming.methods, ...resuming.loaded],
		[logFile]: loads,
	});

	return [
		claim(
			first !== undefined && second !== undefined && first.session.id === second.session.id,
			`the continuation ran in the writer's own pi session (${listed(Arr.map(runs, ({ session }) => session.id))})`,
		),
		claim(
			Arr.contains(opening.methods, "session/new") &&
				!Arr.contains(resuming.methods, "session/new") &&
				Arr.contains(resuming.loaded, conversation),
			`the first agy got session/new and answered ${conversation}, the second got session/load ${listed(resuming.loaded)} and no session/new`,
		),
		claim(
			Arr.some(loads, Str.endsWith("session/load")),
			`agy's log ${logFile} records the session/load request (${listed(loads)})`,
		),
	];
});

interface Answer {
	readonly launch: Option.Option<Launch>;
	readonly text: string;
	readonly model: string;
}

const answerClaim = ({ launch, text, model: expected }: Answer) => {
	const seen = Option.match(launch, {
		onNone: () => "no such run",
		onSome: (found) => `${found.name} settled ${found.status} with "${found.text}" on ${listed(modelsOf(found))}`,
	});

	const ok = Option.exists(
		launch,
		(found) =>
			found.status === "done" && Str.includes(text)(found.text) && Arr.join(modelsOf(found), ",") === expected,
	);

	return claim(ok, `a run settled done with "${text}" on ${expected}, as its session's messages show (${seen})`);
};

const answerClaims = (launches: ReadonlyArray<Launch>) => {
	const writerRuns = named(writer)(launches);
	const first = (name: string) => Arr.head(named(name)(launches));

	return Arr.map(
		[
			{ launch: Arr.get(writerRuns, 0), text: answers[writer], model: acpModel },
			{ launch: Arr.get(writerRuns, 1), text: token, model: acpModel },
			{ launch: first(reader), text: answers[reader], model: acpModel },
			{ launch: first(control), text: answers[control], model: "ultra-a/claude-fable-5-2" },
		],
		answerClaim,
	);
};

const noTerminal = ({ env }: Spawn) => !Arr.some(env, Str.startsWith("HC_TERMINAL_ID="));

const conversationsOf = (spawns: ReadonlyArray<Spawn>) => Arr.map(spawns, conversationOf);

const opened = (conversations: ReadonlyArray<Conversation>, at: number) =>
	Arr.get(conversations, at).pipe(
		Option.flatMap(({ opened: ids }) => Arr.head(ids)),
		Option.getOrElse(() => "none"),
	);

const play = Effect.fn("play")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const humanGemini = `${yield* Config.String("HOME")}/.gemini`;
	const geminiBefore = yield* treeHash(run, humanGemini);
	const unitsBefore = yield* unitsOf(run);
	const agy = yield* installShim(run);
	const hook = yield* fs.realPath(`${run.agentDir}/bin/agy-hook`);
	const project = yield* plant(run);

	yield* followEvents(run);
	yield* run.root.prompt(start, "2 minutes");

	const firstRound = yield* settledAll(run, { [writer]: 1, [reader]: 1, [control]: 1 });
	const leftFirst = yield* agyLeft(run, agy);
	const pluginDir = `${geminiDirOfRun(run)}/config/plugins/pi-harness`;
	const validated = yield* run.exec([agy, "plugin", "validate", pluginDir, "--strict"]);

	yield* run.say({ "agy plugin validate --strict": [String(validated.code), validated.output] });
	yield* run.root.prompt(`${continueWriter} continues "${only(writer)(firstRound).handle}"`, "2 minutes");

	const launches = yield* settledAll(run, { [writer]: 2 });
	const leftSecond = yield* agyLeft(run, agy);
	const spawns = yield* spawnsOf(run);
	const events = yield* hcEvents(run);
	const by = (name: string) => Arr.filter(spawns, startedIn(events.terminalsOf(name)));

	const started = {
		writer: by(writer),
		reader: by(reader),
		control: by(control),
		root: Arr.filter(spawns, noTerminal),
	};

	const shell = yield* fs.realPath("/bin/sh");
	const shells = yield* processesOf(run, shell);
	const writerConversations = conversationsOf(started.writer);
	const readerConversations = conversationsOf(started.reader);
	const readerTranscript = yield* transcriptOf(run, opened(readerConversations, 0));
	const units = yield* unitsLeft(run, unitsBefore);
	const geminiAfter = yield* treeHash(run, humanGemini);

	yield* run.say({ spawns: Arr.map(spawns, ({ pid, args, env }) => `${pid} ${args} (${listed(env)})`) });
	yield* run.say({ "pi-ow units this run added": units.added, "of this run": units.ofRun });

	const claims = [
		claim(
			validated.code === 0,
			`agy plugin validate --strict passes on ${pluginDir} (exit ${String(validated.code)})`,
		),
		...spawnClaims(run, { spawns, hook, started, launches }),
		yield* sessionStartClaim(run, writer, opened(writerConversations, 0)),
		yield* sessionStartClaim(run, reader, opened(readerConversations, 0)),
		...(yield* writerClaims(run, project, opened(writerConversations, 0))),
		...(yield* labelClaims(run, { labelsOf: events.labelsOf, readerTools: readerTranscript.toolCalls.length })),
		...answerClaims(launches),
		...(yield* resumeClaims(run, {
			runs: named(writer)(launches),
			opening: Option.getOrElse(Arr.get(writerConversations, 0), () => ({ methods: [], opened: [], loaded: [] })),
			resuming: Option.getOrElse(Arr.get(writerConversations, 1), () => ({ methods: [], opened: [], loaded: [] })),
		})),
		claim(
			Arr.isReadonlyArrayNonEmpty(shells),
			`the process scan finds this run's own ${shell}, so its empty answers for agy are real (${String(shells.length)} found)`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(leftFirst),
			`no agy process of this run is left after the first round (${listed(leftFirst)})`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(leftSecond),
			`no agy process of this run is left after the continuation (${listed(leftSecond)})`,
		),
		claim(Arr.isReadonlyArrayEmpty(units.ofRun), `no pi-ow-* unit of this run is left (${listed(units.ofRun)})`),
		claim(
			geminiBefore === geminiAfter,
			`the listing of ${humanGemini} is unchanged (${geminiBefore} before, ${geminiAfter} after)`,
		),
	];

	yield* Effect.forEach(claims, ({ ok, said }) => run.say(`${ok ? "holds" : "FAILS"} ${said}`));
	yield* Effect.forEach(claims, ({ ok, said }) => run.check(ok, said));
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play,
});
