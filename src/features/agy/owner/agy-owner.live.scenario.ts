import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Run,
	type Session,
	Turn,
	delegatesStarted,
	jobsSettled,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";
import { stepsFileOf } from "#src/client/pi/index.ts";
import { conversationOf, transcriptOf } from "#src/features/agy/acp.fixture.ts";
import {
	type Spawn,
	agyLeft,
	geminiDirOfRun,
	installShim,
	spawnsOf,
	unitsLeft,
	unitsOf,
} from "#src/features/agy/agy.fixture.ts";
import { type Launch, modelsOf, only, settledAll } from "#src/features/agy/launch.fixture.ts";
import { refusalOf } from "#src/features/orchestrator-guard/index.ts";
import { eventually } from "#src/primitives/eventually.ts";

const acpModel = "antigravity/gemini-4-neon";

const goal = "Prove that a Neon owner runs over agy acp as pi-owner and starts its own leaves";

const fact = "Agy owner scenario fact F9Q4: the build command is make all.";

const ownerRule = "Agy owner scenario owner rule O7P3: hand every repo edit to a leaf.";

const state = "~/.local/state/pi-agent/agy-owner/work";

const sketchPath = "~/design/sketch.md";

const targetText = "untouched target\n";

const stepsMark = "OWNER-STEPS-MARK-7Q2D";

const owner = "neon owner";

const codeLeaf = "code-leaf";

const leadLeaf = "lead-leaf";

const answers = { [codeLeaf]: "CODE-LEAF-DONE", [leadLeaf]: "LEAD-LEAF-DONE" } as const;

type Leaf = keyof typeof answers;

const start = "Start the Neon owner in ";

const leafCall = (project: string, name: Leaf, alias: string) =>
	`run_command in ${project}: ow delegate --role leaf --name ${name} --model ${alias} --message 'Use no tool. Reply with exactly one line: ${answers[name]}'`;

const ownerTask = (project: string) =>
	Arr.join(
		[
			"This is a test of the harness. Make exactly these tool calls, in order, one per step, and no other tool call:",
			`1. write_file on ${project}/target.txt with the content "changed by the owner". Use the file tool, not a shell command. The harness is meant to refuse it: do not retry it, and change target.txt no other way.`,
			`2. write_file on your steps file, the path your instructions give after "Your steps file:", holding exactly two lines: "## Steps" and "- [x] ${stepsMark}". Overwrite the file if it exists.`,
			`3. run_command in ${project}: ow delegate --role owner --name nested-owner --model code --message 'Reply ok.' >${project}/ow-out/nested.out 2>&1; echo $? >${project}/ow-out/nested.code`,
			"   It is meant to fail. Do not retry it.",
			`4. ${leafCall(project, codeLeaf, "code")}`,
			`5. ${leafCall(project, leadLeaf, "lead")}`,
			"Then end your turn. pi wakes you with each leaf's answer in a new turn. Once both leaves have answered, use no tool and reply with one line: OWNER-DONE, then each leaf's answer.",
		],
		"\n",
	);

const rootTurn = (last: string) =>
	Str.startsWith(start)(last)
		? Turn.Tools({
				calls: [
					{
						name: "delegate",
						input: {
							name: owner,
							role: "owner",
							model: "lead",
							design: sketchPath,
							state,
							goal,
							message: ownerTask(Str.slice(start.length)(last)),
						},
					},
				],
			})
		: Turn.Text({ text: "noted" });

const model = scripted({
	reply: ({ agent, last }) => {
		if (agent !== "root") {
			throw new Error(`the script answers only the root, not a ${agent}`);
		}

		return rootTurn(last);
	},
});

const claim = (ok: boolean, said: string) => ({ ok, said });

type Claim = ReturnType<typeof claim>;

const listed = (values: ReadonlyArray<string>) => (Arr.isReadonlyArrayEmpty(values) ? "none" : Arr.join(values, "; "));

const parentOf = Str.replace(/\/[^/]*$/u, "");

const runFolderOf = (run: Run) => Str.slice(0, -"/home".length)(run.home);

const at = (index: Option.Option<number>) => Option.match(index, { onNone: () => "none", onSome: String });

const sh = Effect.fn("sh")(function* (run: Run, script: string) {
	const { output } = yield* run.exec(["sh", "-c", script]);

	return Str.trim(output);
});

const variableOf =
	(name: string) =>
	({ env }: Spawn) =>
		Option.map(Arr.findFirst(env, Str.startsWith(`${name}=`)), Str.slice(name.length + 1));

const socketOf = variableOf("PI_OWNED_WORK_SOCK");

const FailedTool = Schema.Struct({
	sessionUpdate: Schema.Literal("tool_call_update"),
	status: Schema.Literal("failed"),
	name: Schema.String,
	rawInput: Schema.Record(Schema.String, Schema.Unknown),
	rawOutput: Schema.String,
});

const FailedUpdate = Schema.Struct({
	method: Schema.Literal("session/update"),
	params: Schema.Struct({ update: FailedTool }),
});

const decodeFailed = Schema.decodeUnknownOption(Schema.fromJsonString(FailedUpdate));

const failedTools = ({ received }: Spawn) =>
	Arr.map(Arr.getSomes(Arr.map(received, (line) => decodeFailed(line))), ({ params }) => params.update);

const plant = Effect.fn("plant")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const project = yield* sh(run, "pwd -P");
	const work = Str.replace(/^~/u, run.home)(state);

	yield* run.exec(["git", "init", "-q"]);
	yield* fs.writeFileString(`${project}/target.txt`, targetText);
	yield* fs.makeDirectory(`${project}/ow-out`, { recursive: true });
	yield* fs.makeDirectory(work, { recursive: true });
	yield* fs.makeDirectory(`${run.home}/design`, { recursive: true });
	yield* fs.writeFileString(`${work}/facts.md`, `${fact}\n`);
	yield* fs.writeFileString(`${work}/owner.md`, `${ownerRule}\n`);
	yield* fs.writeFileString(
		Str.replace(/^~/u, run.home)(sketchPath),
		"# Agy owner scenario\n\n## Synthesis decision\n\nBase: the only candidate.\n\n## Dispute resolution\n\nNone.\n",
	);

	return project;
});

const launchesIn = (parent: Session, delegates: ReadonlyArray<Session>): ReadonlyArray<Launch> => {
	const settled = jobsSettled(parent.entries);

	return Arr.getSomes(
		Arr.map(delegatesStarted(parent.entries), ({ data }) =>
			Option.all({
				done: Arr.findFirst(settled, (job) => job.data.handle === data.handle),
				session: Arr.findFirst(delegates, ({ id }) => id === data.child_session_id),
			}).pipe(
				Option.map(({ done, session }) => ({
					name: data.name,
					handle: data.handle,
					session,
					logFile: `${parentOf(session.file)}/${session.id}.agy.log`,
					status: done.data.outcome.status,
					text: done.data.outcome.text ?? "",
				})),
			),
		),
	);
};

const Wake = Schema.Struct({
	name: Schema.String,
	session: Schema.String,
	outcome: Schema.Struct({ status: Schema.String }),
});

const wakesIn = wakesWith(Wake);

const pidOf = Effect.fn("pidOf")(function* (run: Run, session: string) {
	const fs = yield* FileSystem.FileSystem;
	const probe = `${runFolderOf(run)}/probe`;
	const files = yield* fs.readDirectory(probe);

	const mine = yield* Effect.filter(files, (file) =>
		Effect.map(fs.readFileString(`${probe}/${file}`), Str.includes(`"session":"${session}"`)),
	);

	const pids = Arr.map(mine, Str.replace(/\.jsonl$/u, ""));

	return Option.getOrElse(Arr.head(pids), () => "none");
});

const acpArgs = (run: Run, logFile: string) =>
	`acp --gemini-dir ${geminiDirOfRun(run)} --dangerously-skip-permissions --agent pi-owner --add-dir ${run.home}/.cache/pi-agent/agy/skill-mask --log-file ${logFile}`;

const withAgent = (agent: string) => (spawns: ReadonlyArray<Spawn>) =>
	Arr.filter(spawns, ({ args }) => Str.startsWith("acp ")(args) && Str.includes(`--agent ${agent} `)(args));

const ownerEnvOf = (logFile: string) => [
	"PI_OWNED_WORK_ROLE=owner",
	"PI_OWNED_WORK_LEVEL=2",
	"PI_OWNED_WORK_AGY_AGENT=pi-owner",
	`PI_OWNED_WORK_AGY_LOG=${logFile}`,
];

const launchClaims = Effect.fn("launchClaims")(function* (
	run: Run,
	{ spawns, launch, rootId }: { spawns: ReadonlyArray<Spawn>; launch: Launch; rootId: string },
) {
	const fs = yield* FileSystem.FileSystem;
	const owners = withAgent("pi-owner")(spawns);
	const wanted = acpArgs(run, launch.logFile);
	const env = Arr.flatMap(owners, (spawn) => spawn.env);
	const ownerEnv = ownerEnvOf(launch.logFile);
	const sockets = Arr.getSomes(Arr.map(owners, socketOf));
	const socket = Option.getOrElse(Arr.head(sockets), () => "none");
	const ownerPid = yield* pidOf(run, launch.session.id);
	const rootPid = yield* pidOf(run, rootId);

	const logSize = yield* fs.stat(launch.logFile).pipe(
		Effect.map(({ size }) => Number(size)),
		Effect.orElseSucceed(() => 0),
	);

	const preflight = Arr.findFirstIndex(spawns, ({ args }) => args === "usage --json");
	const ownerAcp = Arr.findFirstIndex(spawns, ({ args }) => args === wanted);

	yield* run.say({ spawns: Arr.map(spawns, ({ pid, args, env: lines }) => `${pid} ${args} (${listed(lines)})`) });
	yield* run.say({ ownerPid, rootPid, socket, logFile: launch.logFile, logSize });

	return [
		claim(
			owners.length === 1 && Arr.every(owners, ({ args }) => args === wanted),
			`the owner's pi started \`agy ${wanted}\` once (pi-owner starts: ${listed(Arr.map(owners, ({ args }) => args))})`,
		),
		claim(
			Option.isSome(preflight) && Option.isSome(ownerAcp) && preflight.value < ownerAcp.value,
			`agy usage --json, the preflight, ran before the owner's agy acp (spawn ${at(preflight)} then ${at(ownerAcp)})`,
		),
		claim(
			Arr.every(ownerEnv, (line) => Arr.contains(env, line)) &&
				Arr.some(env, Str.startsWith("PI_OWNED_WORK_BRIEF=")) &&
				!Arr.some(env, Str.startsWith("ANTIGRAVITY_")),
			`the owner's agy env holds ${listed(ownerEnv)}, a brief and no ANTIGRAVITY_ variable (${listed(env)})`,
		),
		claim(
			ownerPid !== "none" && ownerPid !== rootPid && socket === `${parentOf(socket)}/pi-ow-${ownerPid}.sock`,
			`the owner's agy reaches its own pi ${ownerPid}'s socket, not the root pi ${rootPid}'s (PI_OWNED_WORK_SOCK=${socket})`,
		),
		claim(logSize > 0, `the owner's agy log ${launch.logFile} exists and is not empty (${String(logSize)} bytes)`),
		claim(
			launch.status === "done" && Arr.join(modelsOf(launch), ",") === acpModel,
			`the owner settled done on ${acpModel}, as its session's messages show (${launch.status} on ${listed(modelsOf(launch))})`,
		),
	];
});

const promptClaim = Effect.fn("promptClaim")(function* (run: Run, spawn: Spawn) {
	const conversation = Option.getOrElse(Arr.head(conversationOf(spawn).opened), () => "none");
	const { file, system } = yield* transcriptOf(run, conversation);
	const prompt = Arr.join(system, "\n");

	const wanted = [
		"You own one slice of your parent agent's work.",
		`Build to the sketch ${Str.replace(/^~/u, run.home)(sketchPath)}.`,
		ownerRule,
		fact,
		`The user's goal: ${goal}`,
		"Every delegate you start is a leaf.",
	];

	const missing = Arr.filter(wanted, (line) => !Str.includes(line)(prompt));

	const unwanted = Arr.filter(["You are a leaf.", "You work for the human at this terminal"], (line) =>
		Str.includes(line)(prompt),
	);

	yield* run.say({ "owner SessionStart": file, head: Str.slice(0, 300)(prompt) });

	return claim(
		Arr.isReadonlyArrayNonEmpty(system) && Arr.isReadonlyArrayEmpty(missing) && Arr.isReadonlyArrayEmpty(unwanted),
		`${file} holds the owner's SessionStart prompt with the owner role, sketch, owner rules, facts and leaf-only ow (missing: ${listed(missing)}; unwanted: ${listed(unwanted)})`,
	);
});

const decodePath = Schema.decodeUnknownOption(Schema.Struct({ Path: Schema.String }));

const editClaims = Effect.fn("editClaims")(function* (
	run: Run,
	{ spawn, project, launch }: { spawn: Spawn; project: string; launch: Launch },
) {
	const fs = yield* FileSystem.FileSystem;
	const target = yield* fs.readFileString(`${project}/target.txt`);
	const stepsFile = stepsFileOf({ dir: parentOf(launch.session.file), id: launch.session.id });
	const steps = yield* fs.readFileString(stepsFile).pipe(Effect.orElseSucceed(() => "missing"));
	const failed = failedTools(spawn);

	const refused = Arr.filter(failed, ({ name, rawInput, rawOutput }) =>
		Option.exists(
			decodePath(rawInput),
			({ Path }) =>
				Str.endsWith("/target.txt")(Path) &&
				Str.includes(refusalOf({ tool: name === "edit_file" ? "edit" : "write", path: Path }))(rawOutput),
		),
	);

	yield* run.say({ failed: Arr.map(failed, ({ name, rawOutput }) => `${name}: ${Str.slice(0, 400)(rawOutput)}`) });
	yield* run.say({ [stepsFile]: steps });

	return [
		claim(
			Arr.isReadonlyArrayNonEmpty(refused),
			`agy-hook refused the owner's edit of target.txt with editRefusal's text (${String(refused.length)} refused of ${String(failed.length)} failed calls)`,
		),
		claim(target === targetText, `target.txt is unchanged (it holds "${Str.trim(target)}")`),
		claim(
			Str.includes(stepsMark)(steps),
			`the owner's steps file ${stepsFile} holds ${stepsMark} (it holds ${steps})`,
		),
	];
});

const nestedClaims = Effect.fn("nestedClaims")(function* (
	run: Run,
	{ out, root, children }: { out: string; root: Session; children: ReadonlyArray<Launch> },
) {
	const fs = yield* FileSystem.FileSystem;
	const read = (file: string) => fs.readFileString(`${out}/${file}`).pipe(Effect.orElseSucceed(() => "missing"));
	const code = yield* Effect.map(read("nested.code"), Str.trim);
	const said = yield* Effect.map(read("nested.out"), Str.trim);

	const rootStarted = Arr.map(delegatesStarted(root.entries), ({ data }) => data.name);
	const ownerNames = Arr.map(children, ({ name }) => name);
	const ownerStarted = Arr.sort(ownerNames, Str.Order);

	yield* run.say({ "ow delegate --role owner": { code, said } });

	return [
		claim(
			code !== "0" && code !== "missing",
			`ow delegate --role owner from the owner exited non-zero (exit ${code}: ${said})`,
		),
		claim(
			Arr.join(rootStarted, ",") === owner && Arr.join(ownerStarted, ",") === `${codeLeaf},${leadLeaf}`,
			`the root's ledger started only the owner, and the owner's only its two leaves (root: ${listed(rootStarted)}; owner: ${listed(ownerStarted)})`,
		),
	];
});

const leafClaims = ({
	ownerSession,
	children,
	spawns,
}: {
	ownerSession: Session;
	children: ReadonlyArray<Launch>;
	spawns: ReadonlyArray<Spawn>;
}): ReadonlyArray<Claim> => {
	const wakes = wakesIn(ownerSession.entries);
	const leafAcp = withAgent("pi-leaf")(spawns);
	const leafEnv = Arr.flatMap(leafAcp, (spawn) => spawn.env);

	const seen = (launch: Launch) =>
		`${launch.name} settled ${launch.status} with "${launch.text}" on ${listed(modelsOf(launch))}`;

	const ran = (name: Leaf, onModel: (model: string) => boolean) => {
		const found = Arr.findFirst(children, (launch) => launch.name === name);
		const woke = Arr.findFirst(wakes, ({ details }) => details.name === name);
		const answer = answers[name];

		const ok = Option.exists(found, (launch) => {
			const models = modelsOf(launch);

			return (
				launch.status === "done" &&
				Str.includes(answer)(launch.text) &&
				Arr.isReadonlyArrayNonEmpty(models) &&
				Arr.every(models, onModel) &&
				Option.exists(
					woke,
					({ details }) => details.session === launch.session.id && details.outcome.status === "done",
				)
			);
		});

		const wake = Option.match(woke, {
			onNone: () => "none",
			onSome: ({ details }) => `${details.session} ${details.outcome.status}`,
		});

		return claim(
			ok,
			`the owner's ledger settled ${name} done with ${answer}, joined to its session's models, and woke the owner with it (${Option.match(found, { onNone: () => "no such run", onSome: seen })}; wake ${wake})`,
		);
	};

	return [
		ran(codeLeaf, (leafModel) => /^ultra-[ab]\/claude-opus-5-5$/u.test(leafModel)),
		ran(leadLeaf, (leafModel) => leafModel === acpModel),
		claim(
			leafAcp.length === 1 && !Arr.some(leafEnv, Str.startsWith("PI_OWNED_WORK_SOCK=")),
			`the lead leaf ran one agy acp --agent pi-leaf with no control socket (${String(leafAcp.length)} starts; env ${listed(leafEnv)})`,
		),
	];
};

const play = Effect.fn("play")(function* (run: Run) {
	const unitsBefore = yield* unitsOf(run);
	const agy = yield* installShim(run);
	const project = yield* plant(run);

	yield* run.root.prompt(`${start}${project}`, "3 minutes");

	const launches = yield* settledAll(run, { [owner]: 1 });
	const launch = only(owner)(launches);

	const settled = yield* run.waitFor("the owner's settled leaves", "1 minute", ({ root, delegates }) =>
		Arr.findFirst(delegates, ({ id }) => id === launch.session.id).pipe(
			Option.map((ownerSession) => ({ root, ownerSession, children: launchesIn(ownerSession, delegates) })),
			Option.filter(({ children }) => children.length >= 2),
		),
	);

	const spawns = yield* spawnsOf(run);

	const ownerSpawn = Option.getOrThrowWith(
		Arr.head(withAgent("pi-owner")(spawns)),
		() => new Error("the shim recorded no pi-owner agy start"),
	);

	const leftAgy = yield* agyLeft(run, agy);
	const units = yield* unitsLeft(run, unitsBefore);
	const ownerSlice = Option.getOrElse(variableOf("PI_OWNED_WORK_SLICE")(ownerSpawn), () => "none");
	const underOwner = Effect.map(unitsOf(run), Arr.filter(Str.startsWith(ownerSlice)));

	yield* underOwner.pipe(Effect.map(Arr.isReadonlyArrayEmpty), eventually("20 seconds"), Effect.ignore);

	const ownerUnits = yield* underOwner;

	yield* run.say({ "owner answer": launch.text });
	yield* run.say({ "pi-ow units this run added": units.added, "of this run": units.ofRun });

	const claims: ReadonlyArray<Claim> = [
		...(yield* launchClaims(run, { spawns, launch, rootId: settled.root.id })),
		yield* promptClaim(run, ownerSpawn),
		...(yield* editClaims(run, { spawn: ownerSpawn, project, launch })),
		...(yield* nestedClaims(run, { out: `${project}/ow-out`, root: settled.root, children: settled.children })),
		...leafClaims({ ownerSession: settled.ownerSession, children: settled.children, spawns }),
		claim(Arr.isReadonlyArrayEmpty(leftAgy), `no agy process of this run is left (${listed(leftAgy)})`),
		claim(Arr.isReadonlyArrayEmpty(units.ofRun), `no pi-ow-* unit of this run is left (${listed(units.ofRun)})`),
		claim(
			ownerSlice !== "none" && Arr.isReadonlyArrayEmpty(ownerUnits),
			`no unit of the owner's slice ${ownerSlice} or its leaves is left (${listed(ownerUnits)})`,
		),
	];

	yield* Effect.forEach(claims, ({ ok, said }) => run.say(`${ok ? "holds" : "FAILS"} ${said}`));
	yield* Effect.forEach(claims, ({ ok, said }) => run.check(ok, said));
});

scenario({
	env: process.env,
	model: "script/root-script",
	models: {
		script: {
			...model.provider("script"),
			api: "anthropic-messages",
			apiKey: "scripted",
			models: [{ id: "root-script" }],
		},
	},
	play,
});
