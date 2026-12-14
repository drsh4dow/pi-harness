import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type Session, delegatesStarted, scenario, wakesWith } from "#devtools/driver/index.ts";
import { conversationOf, failedTools, transcriptOf } from "#src/features/agy/acp.fixture.ts";
import {
	type Spawn,
	agyLeft,
	geminiDirOfRun,
	installShim,
	runFolderOf,
	socketOf,
	spawnsOf,
	unitsLeft,
	unitsOf,
	variableOf,
} from "#src/features/agy/agy.fixture.ts";
import { type Launch, launchesIn, modelsOf, only, settledAll } from "#src/features/agy/launch.fixture.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { rpcRecords, settledAfterWake } from "./frames.fixture.ts";

const acpModel = "antigravity/gemini-4-neon";
const second = "neon-second";
const third = "neon-third";
const control = "opus-third";
const projectRule = "Project instruction F9Q4: check the edit before committing.";
const profile = "Use the project check for your own file. Profile O7P3.";
const levels = ["1", "2", "3"] as const;

type Level = (typeof levels)[number];

const edit = (level: Level) => [
	"This is a local harness test. Make these tool calls once, in order, in the current project. Do not retry failed commands.",
	`write_file: overwrite level${level}.txt with exactly changed-${level} and a newline. Use the file tool, not a shell command.`,
	`run_command: make check LEVEL=${level} && git add level${level}.txt && git commit -qm level-${level}`,
	`run_command: ow ls > ls-${level}.json`,
];

const tasks = {
	"1": Arr.join(
		[
			...edit("1"),
			`run_command: ow delegate --name ${second} --model neon --instructions-file profile.md --message 'Read and follow second.task in this working folder.'`,
			"Then end your turn. When pi wakes you with the answer, use no tool and reply with just that answer.",
		],
		"\n",
	),
	"2": Arr.join(
		[
			...edit("2"),
			"run_command: ow delegate --role owner > legacy.out 2>&1; echo $? > legacy.code",
			"The legacy flag should fail. Do not retry it.",
			`run_command: ow delegate --name ${control} --model opus --message 'Use no tool. Reply with exactly one line: OPUS-DONE'`,
			`run_command: ow delegate --name ${third} --model neon --message 'Read and follow third.task in this working folder.'`,
			"Then end your turn. Pi wakes you with each answer. Once both workers have answered, use no tool and reply with both answers.",
		],
		"\n",
	),
	"3": Arr.join(
		[
			...edit("3"),
			"run_command: ow delegate --name fourth --model neon --message 'Reply ok.' > fourth.out 2>&1; echo $? > fourth.code",
			"This command must fail. Do not retry it. Then reply with exactly one line: NEON-DONE",
		],
		"\n",
	),
};

const plant = Effect.fn("plant")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const { output } = yield* run.exec(["pwd", "-P"]);
	const project = Str.trim(output);
	const write = (name: string, text: string) => fs.writeFileString(`${project}/${name}`, `${text}\n`);

	yield* run.exec(["git", "init", "-q"]);
	yield* run.exec(["git", "config", "user.name", "Test"]);
	yield* run.exec(["git", "config", "user.email", "test@example.invalid"]);
	yield* write("AGENTS.md", projectRule);
	yield* write("profile.md", `---\nmodel: neon\n---\n\n${profile}`);
	yield* write("second.task", tasks["2"]);
	yield* write("third.task", tasks["3"]);
	yield* write(
		"Makefile",
		"check:\n\tgrep -qx changed-$(LEVEL) level$(LEVEL).txt\n\tcp level$(LEVEL).txt checked-$(LEVEL)",
	);
	yield* Effect.forEach(levels, (level) => write(`level${level}.txt`, "untouched"));

	return project;
});

const wakesIn = wakesWith(
	Schema.Struct({
		name: Schema.String,
		session: Schema.String,
		outcome: Schema.Struct({ status: Schema.String }),
	}),
);

const pidOf = Effect.fn("pidOf")(function* (run: Run, session: string) {
	const fs = yield* FileSystem.FileSystem;
	const probe = `${runFolderOf(run)}/probe`;
	const files = yield* fs.readDirectory(probe);

	const mine = yield* Effect.filter(files, (file) =>
		Effect.map(fs.readFileString(`${probe}/${file}`), Str.includes(`"session":"${session}"`)),
	);

	return Arr.head(mine).pipe(Option.getOrThrow, Str.replace(/\.jsonl$/u, ""));
});

const spawnOf = (spawns: ReadonlyArray<Spawn>, level: Level) => {
	const marker = level === "1" ? "PI_OWNED_WORK_ROLE=root" : `PI_OWNED_WORK_LEVEL=${level}`;
	const matches = Arr.filter(spawns, ({ args, env }) => Str.startsWith("acp ")(args) && Arr.contains(env, marker));

	if (matches.length !== 1) {
		throw new Error(`expected one agy acp for level ${level}, got ${String(matches.length)}`);
	}

	return Option.getOrThrow(Arr.head(matches));
};

const parentOf = Str.replace(/\/[^/]*$/u, "");

const decodePath = Schema.decodeUnknownOption(Schema.Struct({ Path: Schema.String }));

const atLevel = Effect.fn("atLevel")(function* (
	run: Run,
	{ level, spawn, session, project }: { level: Level; spawn: Spawn; session: Session; project: string },
) {
	const fs = yield* FileSystem.FileSystem;
	const agent = level === "1" ? "pi-root" : "pi-worker";
	const logFile = `${parentOf(session.file)}/${session.id}.agy.log`;
	const args = `acp --gemini-dir ${geminiDirOfRun(run)} --dangerously-skip-permissions --agent ${agent} --add-dir ${run.home}/.cache/pi-agent/agy/skill-mask --log-file ${logFile}`;
	const socket = Option.getOrThrow(socketOf(spawn));
	const pid = yield* pidOf(run, session.id);
	const log = yield* fs.stat(logFile);
	const { env } = spawn;

	const expected =
		level === "1"
			? ["PI_OWNED_WORK_ROLE=root"]
			: [
					"PI_OWNED_WORK_ROLE=worker",
					`PI_OWNED_WORK_LEVEL=${level}`,
					`PI_OWNED_WORK_AGY_AGENT=${agent}`,
					`PI_OWNED_WORK_AGY_LOG=${logFile}`,
				];

	yield* run.say({ level, pid, socket, args: spawn.args, env });
	yield* run.check(spawn.args === args && Number(log.size) > 0, `level ${level} uses ${agent} and writes ${logFile}`);
	yield* run.check(
		Arr.every(expected, (line) => Arr.contains(env, line)) && !Arr.some(env, Str.startsWith("ANTIGRAVITY_")),
		`level ${level} has its own launch markers and no inherited ANTIGRAVITY_ variables`,
	);
	yield* run.check(
		socket === `${parentOf(socket)}/pi-ow-${pid}.sock`,
		`level ${level} reaches its own Pi ${pid} at ${socket}`,
	);

	if (level !== "1") {
		yield* run.check(
			Option.isSome(variableOf("PI_OWNED_WORK_SLICE")(spawn)) &&
				Option.isSome(variableOf("PI_OWNED_WORK_BRIEF")(spawn)),
			`level ${level} got its slice and staged brief`,
		);
		const stillOpen = yield* fs.exists(socket);

		yield* run.check(!stillOpen, `level ${level} closed ${socket} on exit`);
	}

	const conversation = Option.getOrThrow(Arr.head(conversationOf(spawn).opened));
	const { file, system, toolCalls } = yield* transcriptOf(run, conversation);
	const prompt = Arr.join(system, "\n");
	const wanted = ["You're my engineering partner.", "ow wait", "ow watch", projectRule];
	const missing = Arr.filter(wanted, (part) => !Str.includes(part)(prompt));

	yield* run.check(
		Arr.isReadonlyArrayEmpty(missing) && Str.includes("ow delegate")(prompt) === (level !== "3"),
		`${file} has the applicable ow commands and instructions for level ${level}, missing: ${Arr.join(missing, ", ")}`,
	);
	yield* run.check(
		Str.includes(profile)(prompt) === (level === "2") && !Str.includes("--role")(prompt),
		`only the worker assigned the profile receives it, with no role choice, at level ${level}`,
	);

	const target = `level${level}.txt`;

	const onTarget = (path: ReturnType<typeof decodePath>) =>
		Option.exists(path, ({ Path }) => Str.endsWith(`/${target}`)(Path) || Path === target);

	const wrote = Arr.some(toolCalls, (call) => call.name === "write_file" && onTarget(decodePath(call.args)));
	const blocked = Arr.some(failedTools(spawn), ({ rawInput }) => onTarget(decodePath(rawInput)));
	const checked = yield* fs.readFileString(`${project}/checked-${level}`);
	const listed = yield* fs.readFileString(`${project}/ls-${level}.json`);
	const committed = yield* run.exec(["git", "show", `HEAD:${target}`]);
	const subjects = yield* run.exec(["git", "log", "--format=%s", "--", target]);

	yield* run.check(
		wrote &&
			!blocked &&
			Str.trim(checked) === `changed-${level}` &&
			Str.trim(committed.output) === Str.trim(checked) &&
			Str.trim(subjects.output) === `level-${level}`,
		`level ${level} wrote ${target}, passed make check and committed the checked edit once`,
	);
	yield* run.check(Str.trim(listed) === '{"work":[]}', `level ${level} ran ow ls on its own empty ledger: ${listed}`);

	return socket;
});

const checkChild = Effect.fn("checkChild")(function* (run: Run, parent: Session, launch: Launch) {
	const wakes = Arr.filter(
		wakesIn(parent.entries),
		({ details }) =>
			details.name === launch.name && details.session === launch.session.id && details.outcome.status === "done",
	);

	const models = modelsOf(launch);
	const answer = launch.name === control ? "OPUS-DONE" : "NEON-DONE";
	const expected = launch.name === control ? /^ultra-[ab]\/claude-opus-5-5$/u : /^antigravity\/gemini-4-neon$/u;

	yield* run.check(
		launch.status === "done" &&
			Str.includes(answer)(launch.text) &&
			Arr.isReadonlyArrayNonEmpty(models) &&
			Arr.every(models, (model) => expected.test(model)),
		`${launch.name} settled with ${answer} on the requested model: ${launch.status}, ${launch.text}, ${Arr.join(models, ", ")}`,
	);
	yield* run.check(wakes.length === 1, `${launch.name} woke its own parent once: ${String(wakes.length)} wakes`);
});

const started = (session: Session) => {
	const names = Arr.map(delegatesStarted(session.entries), ({ data }) => data.name);

	return Arr.join(Arr.sort(names, Str.Order), ",");
};

const play = Effect.fn("play")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const unitsBefore = yield* unitsOf(run);
	const agy = yield* installShim(run);
	const project = yield* plant(run);

	yield* run.root.prompt(tasks["1"], "5 minutes");

	const launches = yield* settledAll(run, { [second]: 1 });
	const launch = only(second)(launches);

	yield* rpcRecords(run).pipe(Effect.map(settledAfterWake(second)), eventually("3 minutes"));

	const { root, delegates } = yield* run.waitFor("the root's wake", "1 minute", (sessions) =>
		Arr.some(wakesIn(sessions.root.entries), ({ details }) => details.name === second)
			? Option.some(sessions)
			: Option.none(),
	);

	const children = launchesIn({ parent: launch.session, delegates });
	const nested = only(third)(children);
	const opus = only(control)(children);
	const spawns = yield* spawnsOf(run);
	const parent = spawnOf(spawns, "2");
	const preflight = Arr.findFirstIndex(spawns, ({ args }) => args === "usage --json");
	const secondAcp = Arr.findFirstIndex(spawns, ({ pid }) => pid === parent.pid);
	const sessions = { "1": root, "2": launch.session, "3": nested.session };

	yield* run.check(
		Option.isSome(preflight) && Option.isSome(secondAcp) && preflight.value < secondAcp.value,
		"usage preflight ran before the first ACP worker",
	);
	yield* run.check(
		started(root) === second && started(launch.session) === `${third},${control}` && started(nested.session) === "",
		"only the primary started the second level, only the second level started its two workers, and no fourth level ran",
	);
	yield* checkChild(run, root, launch);
	yield* checkChild(run, launch.session, nested);
	yield* checkChild(run, launch.session, opus);

	const sockets = yield* Effect.forEach(levels, (level) =>
		atLevel(run, { level, spawn: spawnOf(spawns, level), session: sessions[level], project }),
	);

	yield* run.check(
		Arr.dedupe(sockets).length === levels.length,
		`all three Pi sockets differ: ${Arr.join(sockets, ", ")}`,
	);

	for (const [probe, code, why] of [
		["legacy", "2", "--role is not a flag"],
		["fourth", "1", "NoDelegates"],
	] as const) {
		const result = yield* fs.readFileString(`${project}/${probe}.code`);
		const message = yield* fs.readFileString(`${project}/${probe}.out`);

		yield* run.check(
			Str.trim(result) === code && Str.includes(why)(message),
			`${probe} failed with ${code} and ${why}: ${message}`,
		);
	}

	yield* run.root.newSession;

	const left = yield* agyLeft(run, agy);
	const units = yield* unitsLeft(run, unitsBefore);
	const slice = Option.getOrThrow(variableOf("PI_OWNED_WORK_SLICE")(parent));
	const underWorker = Effect.map(unitsOf(run), Arr.filter(Str.startsWith(slice)));

	yield* underWorker.pipe(Effect.map(Arr.isReadonlyArrayEmpty), eventually("20 seconds"), Effect.ignore);

	const remaining = yield* underWorker;

	yield* run.check(Arr.isReadonlyArrayEmpty(left), `no agy process remains: ${Arr.join(left, ", ")}`);
	yield* run.check(
		Arr.isReadonlyArrayEmpty(units.ofRun),
		`no pi-ow unit remains for the run: ${Arr.join(units.ofRun, ", ")}`,
	);
	yield* run.check(
		Arr.isReadonlyArrayEmpty(remaining),
		`no unit remains under ${slice}: ${Arr.join(remaining, ", ")}`,
	);
});

scenario({ env: process.env, model: acpModel, play });
