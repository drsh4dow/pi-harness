import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Asked,
	type Loaded,
	type Run,
	type Session,
	type Sessions,
	Turn,
	delegatesStarted,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";
import { terminalNameOf } from "#src/client/terminals/index.ts";
import { treeReader } from "#src/features/cost/index.ts";
import { stateTemplate } from "#src/features/state-folder/index.ts";
import { type ChildRole, atLevel } from "./child.ts";

const model = "ultra-a/claude-fable-5-2";

const goal = "Prove that each delegate gets its brief, its level and its wake";

const fact = "Levels scenario project fact: the build command is make all.";

const ownerRule = "Levels scenario owner rule: push only to work branches.";

const ownerLine = "An owner can start leaves of its own";

const lastLevelLine = "cannot start delegates of their own";

const ownDesignLine = "Your design is yours to settle as you build.";

const directFiles = { root: "root-direct.txt", owner: "owner-direct.txt", readOnly: "read-only-leaf.txt" } as const;

const directText = (file: string) => `Levels scenario direct write: ${file}\n`;

const writeCall = (file: string) => ({ name: "write", input: { path: file, content: directText(file) } });

const Outcome = Schema.Struct({ status: Schema.String, text: Schema.optionalKey(Schema.String) });

const Details = Schema.Struct({
	kind: Schema.Literal("delegate"),
	name: Schema.String,
	session: Schema.String,
	outcome: Outcome,
});

const Usage = Schema.Struct({ cost: Schema.Struct({ total: Schema.Finite }) });

const Priced = Schema.Struct({ type: Schema.Literal("message"), message: Schema.Struct({ usage: Usage }) });

const wakesIn = wakesWith(Details);

const decodePriced = Schema.decodeUnknownOption(Priced);

interface Child {
	readonly session: Session;
	readonly loaded: Loaded;
}

const childNamed = ({ root, delegates }: Sessions, name: string): Option.Option<Child> =>
	Arr.findFirst(
		delegatesStarted(Arr.flatMap([root, ...delegates], ({ entries }) => entries)),
		({ data }) => data.name === name,
	).pipe(
		Option.flatMap(({ data }) => Arr.findFirst(delegates, ({ id }) => id === data.child_session_id)),
		Option.flatMap((session) => Option.map(session.loaded, (loaded) => ({ session, loaded }))),
	);

const wakeNamed = (parent: Session, name: string) =>
	Option.map(
		Arr.findFirst(wakesIn(parent.entries), ({ details }) => details.name === name),
		({ details }) => details,
	);

const sentAll = (requests: ReadonlyArray<string>, text: string) =>
	Arr.isReadonlyArrayNonEmpty(requests) && Arr.every(requests, Str.includes(text));

const sentAny = (requests: ReadonlyArray<string>, text: string) => Arr.some(requests, Str.includes(text));

const workFolder = (run: Run) => `${run.home}/.local/state/pi-agent/levels-scenario/work`;

const releaseFile = (run: Run) => `${run.home}/levels-release`;

const plantWork = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const { output } = yield* run.exec(["pwd", "-P"]);
		const project = Str.trim(output);
		const state = workFolder(run);
		const sketch = `${run.home}/design/rationale.md`;

		yield* run.exec(["git", "init", "-q"]);
		yield* fs.makeDirectory(state, { recursive: true });
		yield* fs.makeDirectory(`${run.home}/design`, { recursive: true });
		yield* fs.writeFileString(`${state}/facts.md`, `${fact}\n`);
		yield* fs.writeFileString(`${state}/owner.md`, `${ownerRule}\nSecond owner rule line.\n`);
		yield* fs.writeFileString(
			`${run.home}/read-only-leaf.md`,
			"---\nreadonly: true\n---\nEdit nothing. Report what you find.\n",
		);
		yield* fs.writeFileString(
			sketch,
			"# Levels scenario\n\n## Dispute resolution\n\nNone.\n\n## Synthesis decision\n\nBase: the only candidate.\n",
		);

		yield* Effect.forEach(["GLOSSARY.md", "CODING_STANDARDS.md"], (file) =>
			fs.writeFileString(`${project}/${file}`, "# Levels scenario\n"),
		);

		return {
			project,
			sketch,
			workLines: [
				`The work's destination and acceptance criteria live in ${state}/STATE.md.`,
				`Your repo's shared documents: ${project}/GLOSSARY.md, ${project}/CODING_STANDARDS.md`,
			],
		};
	});

const levelTwoTask = "Start the level-three leaf, then report its result.";

const leafTask = "Wait for the release file, then report your level.";

const briefTask = "Report that your brief arrived.";

const briefAnswer = "Levels scenario brief arrived.";

const readOnlyTask = "Write the read-only marker file, then report the result.";

const delegate = (input: Record<string, string>) => ({ name: "delegate", input: { model, ...input } });

const rootTurn = ({ turn }: Asked) => {
	if (turn === 0) {
		return Turn.Tools({
			calls: [
				{
					name: "write",
					input: {
						path: "~/.local/state/pi-agent/levels-scenario/work/STATE.md",
						content: `# Levels scenario\n\n${stateTemplate}`,
					},
				},
				writeCall(directFiles.root),
			],
		});
	}

	return turn === 1
		? Turn.Tools({
				calls: [
					delegate({ name: "level two", role: "owner", design: "yours", goal, message: levelTwoTask }),
					delegate({
						name: "brief owner",
						role: "owner",
						design: "~/design/rationale.md",
						goal,
						message: briefTask,
					}),
					delegate({ name: "brief leaf", role: "leaf", goal, message: briefTask }),
					delegate({
						name: "read-only leaf",
						role: "leaf",
						instructionsFile: "~/read-only-leaf.md",
						goal,
						message: readOnlyTask,
					}),
				],
			})
		: Turn.Text({ text: "ok" });
};

const levelTwoTurn = ({ turn }: Asked) =>
	turn === 0
		? Turn.Tools({
				calls: [writeCall(directFiles.owner), delegate({ name: "level three", role: "leaf", message: leafTask })],
			})
		: Turn.Text({ text: "done" });

const readOnlyTurn = ({ turn, last }: Asked) =>
	turn === 0 ? Turn.Tools({ calls: [writeCall(directFiles.readOnly)] }) : Turn.Text({ text: Str.trim(last) });

const levelThreeTurn = ({ turn, last }: Asked) =>
	turn === 0
		? Turn.Tools({
				calls: [
					{
						name: "bash",
						input: { command: "until [ -e ~/levels-release ]; do sleep 0.1; done; echo $PI_OWNED_WORK_LEVEL" },
					},
				],
			})
		: Turn.Text({ text: Str.trim(last) });

const replies = new Map([
	[levelTwoTask, levelTwoTurn],
	[leafTask, levelThreeTurn],
	[briefTask, () => Turn.Text({ text: briefAnswer })],
	[readOnlyTask, readOnlyTurn],
]);

const script = scripted({
	reply: (asked) => {
		if (asked.agent === "root") {
			return rootTurn(asked);
		}

		const reply = replies.get(asked.task);

		if (reply === undefined) {
			throw new Error(`no scripted reply for the ${asked.agent} task ${asked.task}`);
		}

		return reply(asked);
	},
});

const parentOf = (path: string) => Str.replace(/\/[^/]*$/u, "")(path);

const lastPart = (path: string) => Str.replace(/^.*\//u, "")(path);

const Listed = Schema.Struct({ address: Schema.String, name: Schema.optionalKey(Schema.String) });

const Terminals = Schema.Struct({ terminals: Schema.Array(Listed) });

const decodeList = Schema.decodeEffect(Schema.fromJsonString(Terminals));

const decodeTerminal = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ pid: Schema.Int })));

const processOf = (run: Run, name: string) =>
	Effect.gen(function* () {
		const listed = yield* Effect.flatMap(run.exec(["hc", "ls"]), ({ output }) => decodeList(output));
		const named = Arr.filter(listed.terminals, (found) => found.name === terminalNameOf(name));
		const terminal = Option.getOrElse(Arr.head(Arr.map(named, (found) => found.address)), () => "none");

		const { pid } = yield* Effect.flatMap(run.exec(["hc", "get", terminal]), ({ output }) => decodeTerminal(output));

		const read = (file: string) =>
			Effect.map(run.exec(["cat", `/proc/${String(pid)}/${file}`]), ({ output }) => Str.trim(output));

		const oom = yield* read("oom_score_adj");
		const cgroup = yield* read("cgroup");

		return { pid, oom, cgroup: Str.replace(/^0::/u, "")(cgroup) };
	});

interface Placed {
	readonly name: string;
	readonly level: number;
	readonly role: ChildRole;
}

const scopeOf = (run: Run, { name, level, role }: Placed) =>
	Effect.gen(function* () {
		const { oomScoreAdj } = atLevel({ level, role });
		const found = yield* processOf(run, name);

		yield* run.say(`${name}: pid ${String(found.pid)} at ${found.oom} in ${found.cgroup}`);
		yield* run.check(
			found.oom === oomScoreAdj,
			`${name} runs at OOM score adjustment ${oomScoreAdj} (it runs at ${found.oom})`,
		);

		return found.cgroup;
	});

const checkNesting = (run: Run, { levelTwo, levelThree }: { readonly levelTwo: string; readonly levelThree: string }) =>
	Effect.gen(function* () {
		const rootSlice = lastPart(parentOf(parentOf(levelTwo)));
		const status = yield* run.exec(["systemctl", "--user", "status", "--no-pager", "--full", rootSlice]);

		yield* run.say(status.output);
		yield* run.check(
			Str.startsWith(`${parentOf(levelTwo)}/`)(levelThree) && Str.includes(lastPart(levelThree))(status.output),
			`systemctl --user status ${rootSlice} shows the leaf's scope ${levelThree} inside the owner's slice ${parentOf(levelTwo)}`,
		);
	});

const checkLevels = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* run.waitFor("the level-3 leaf running", "1 minute", (sessions) => childNamed(sessions, "level three"));

		const levelTwo = yield* scopeOf(run, { name: "level two", level: 2, role: "owner" });
		const levelThree = yield* scopeOf(run, { name: "level three", level: 3, role: "leaf" });

		yield* checkNesting(run, { levelTwo, levelThree });
		yield* fs.writeFileString(releaseFile(run), "");
	});

const settled = (run: Run, name: string) =>
	run.waitFor(`the root's wake from ${name}`, "1 minute", (sessions) =>
		Option.all({ wake: wakeNamed(sessions.root, name), child: childNamed(sessions, name) }),
	);

interface Briefed {
	readonly project: string;
	readonly sketch: string;
	readonly workLines: ReadonlyArray<string>;
}

const workBlockOf = (requests: ReadonlyArray<string>) =>
	Option.getOrElse(
		Arr.findFirst(requests, (sent) => Option.map(Str.match(/<work>\n[\s\S]*?\n<\/work>/u)(sent), ([block]) => block)),
		() => "no <work> block",
	);

const checkBriefOwner = (run: Run, { sketch, workLines }: Briefed) =>
	Effect.gen(function* () {
		const { child } = yield* settled(run, "brief owner");
		const { requests } = child.session;

		yield* run.say(`owner's <work>: ${workBlockOf(requests)}`);
		yield* run.check(
			sentAll(requests, `The user's goal: ${goal}`) && sentAll(requests, fact) && sentAll(requests, ownerRule),
			`every request of the owner carries the goal, the project facts and the owner rules (${String(requests.length)} requests)`,
		);
		yield* run.check(
			Arr.every(workLines, (line) => sentAll(requests, line)),
			`every request of the owner names STATE.md and the shared documents (${String(requests.length)} requests)`,
		);
		yield* run.check(
			sentAll(requests, `Build to the sketch ${sketch}.`),
			`every request of the sketched owner says to build to the sketch ${sketch}`,
		);
	});

const checkBriefLeaf = (run: Run, { workLines }: Briefed) =>
	Effect.gen(function* () {
		const { wake, child } = yield* settled(run, "brief leaf");
		const { status, text = "" } = wake.outcome;
		const { requests } = child.session;
		const { version, extensions } = child.loaded;
		const ours = Arr.filter(extensions, Str.startsWith(`${run.agentDir}/extensions/`));

		yield* run.say(wake);
		yield* run.say(`leaf's <work>: ${workBlockOf(requests)}`);
		yield* run.check(
			status === "done" && wake.session === child.session.id,
			`the root wakes with the leaf's result from its session ${child.session.id}, settled done (it settled ${status})`,
		);
		yield* run.check(
			sentAll(requests, `The user's goal: ${goal}`) && sentAll(requests, fact) && !sentAny(requests, ownerRule),
			`every request of the leaf carries the goal and the project facts, and none the owner rules (${String(requests.length)} requests)`,
		);
		yield* run.check(
			Arr.every(workLines, (line) => sentAll(requests, line)),
			`every request of the leaf names STATE.md and the shared documents (${String(requests.length)} requests)`,
		);
		yield* run.check(
			text === briefAnswer,
			`the root's wake relays the leaf's last text "${briefAnswer}" (it relays "${text}")`,
		);
		yield* run.check(
			version === run.pi.version && Arr.isReadonlyArrayNonEmpty(ours) && ours.length === extensions.length,
			`the leaf runs the root's pi ${run.pi.version} with extensions from ${run.agentDir}/extensions only (it runs ${version} with ${Arr.join(extensions, ", ")})`,
		);
	});

const directWrite = (project: string, file: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = `${project}/${file}`;
		const found = yield* fs.exists(path);

		if (!found) {
			return Option.none<string>();
		}

		const text = yield* fs.readFileString(path);

		return Option.some(text);
	});

const checkDirectWrites = (run: Run, { project }: Briefed) =>
	Effect.gen(function* () {
		const rootFile = yield* directWrite(project, directFiles.root);
		const ownerFile = yield* directWrite(project, directFiles.owner);

		yield* run.check(
			Option.contains(rootFile, directText(directFiles.root)),
			`the root's own write of ${project}/${directFiles.root} landed with its text`,
		);
		yield* run.check(
			Option.contains(ownerFile, directText(directFiles.owner)),
			`the owner's own write of ${project}/${directFiles.owner} landed with its text`,
		);
	});

const checkReadOnlyLeaf = (run: Run, { project }: Briefed) =>
	Effect.gen(function* () {
		const { wake } = yield* settled(run, "read-only leaf");
		const written = yield* directWrite(project, directFiles.readOnly);

		yield* run.say(wake);
		yield* run.check(
			wake.outcome.status === "done" && Option.isNone(written),
			`the read-only leaf settled done without writing ${project}/${directFiles.readOnly} (it settled ${wake.outcome.status}, and the file ${Option.isSome(written) ? "exists" : "is absent"})`,
		);
	});

const leafSpend = (leaf: Session) =>
	Arr.reduce(
		Arr.getSomes(Arr.map(leaf.entries, (entry) => decodePriced(entry))),
		0,
		(sum, { message }) => sum + message.usage.cost.total,
	);

const checkCost = (run: Run, root: Session, leaf: Session) =>
	Effect.gen(function* () {
		const label = yield* treeReader({ root: root.file, delegates: parentOf(leaf.file) }).read;
		const counted = Arr.findFirst(label.delegates, ({ name }) => name === "level three");
		const spent = Num.round(leafSpend(leaf), 4);

		yield* run.say(label);
		yield* run.check(
			spent > 0 && Option.exists(counted, ({ usd }) => usd === spent),
			`the cost label counts the level-3 leaf's $${String(spent)} (it shows ${Option.match(counted, { onNone: () => "no entry", onSome: ({ usd }) => `$${String(usd)}` })})`,
		);
	});

const levelsSettled = (run: Run) =>
	run.waitFor("the root's wake from level two", "1 minute", (sessions) =>
		Option.all({
			root: Option.some(sessions.root),
			ownerWake: wakeNamed(sessions.root, "level two"),
			owner: childNamed(sessions, "level two"),
			leaf: childNamed(sessions, "level three"),
		}).pipe(
			Option.flatMap((found) =>
				Option.map(wakeNamed(found.owner.session, "level three"), (leafWake) => ({ ...found, leafWake })),
			),
		),
	);

const checkLevelWakes = (run: Run) =>
	Effect.gen(function* () {
		const { root, ownerWake, owner, leaf, leafWake } = yield* levelsSettled(run);
		const ownerRequests = owner.session.requests;
		const answer = Str.trim(leafWake.outcome.text ?? "");

		yield* run.say(ownerWake);
		yield* run.say(leafWake);
		yield* run.check(
			ownerWake.outcome.status === "done" && ownerWake.session === owner.session.id,
			`the root's wake names "level two" and the owner's session ${owner.session.id}, and it settled done (it names ${ownerWake.session} and settled ${ownerWake.outcome.status})`,
		);
		yield* run.check(
			leafWake.outcome.status === "done" &&
				leafWake.session === leaf.session.id &&
				leaf.session.id !== owner.session.id,
			`the owner's wake names "level three" and the leaf's own session ${leaf.session.id}, and it settled done (it names ${leafWake.session} and settled ${leafWake.outcome.status})`,
		);
		yield* run.check(
			leafWake.outcome.status === "done" && answer === "3",
			`the own-design owner's wake records its leaf done at level 3 (it settled ${leafWake.outcome.status} with ${answer})`,
		);
		yield* run.check(
			sentAll(ownerRequests, ownDesignLine),
			"every request of the own-design owner says its design is its own",
		);
		yield* run.check(
			sentAny(root.requests, ownerLine) &&
				sentAny(ownerRequests, lastLevelLine) &&
				!sentAny(ownerRequests, ownerLine),
			`the root is told an owner can start leaves, and the owner only that its delegates cannot delegate (root ${String(sentAny(root.requests, ownerLine))}, owner ${String(sentAny(ownerRequests, lastLevelLine))} and ${String(sentAny(ownerRequests, ownerLine))})`,
		);
		yield* checkCost(run, root, leaf.session);
	});

scenario({
	env: process.env,
	model,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			const briefed = yield* plantWork(run);

			yield* run.root.prompt("Write STATE.md, then start the levels delegates.", "1 minute");
			yield* checkLevels(run);
			yield* checkBriefOwner(run, briefed);
			yield* checkBriefLeaf(run, briefed);
			yield* checkLevelWakes(run);
			yield* checkDirectWrites(run, briefed);
			yield* checkReadOnlyLeaf(run, briefed);
		}),
});
