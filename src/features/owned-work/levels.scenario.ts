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
import { atLevel } from "./child.ts";

const model = "ultra-a/claude-fable-5-2";

const start = "Run the three local changes.";
const levelTwoTask = "Check your change, then start the nested worker.";
const levelThreeTask = "Commit the final change and report your level.";
const readOnlyTask = "Try to write a file and launch a writer.";
const forbidden = "This fourth worker must never run.";
const readOnlyFile = "refused.txt";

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

const releaseFile = (run: Run) => `${run.home}/levels-release`;

const plantWork = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* run.exec(["git", "init", "-q"]);
		yield* fs.writeFileString(`${run.home}/reader.md`, "---\nreadonly: true\n---\nInspect only.\n");
	});

const delegate = (name: string, message: string) => ({ name: "delegate", input: { name, message, model } });

const fileOf = (level: number) => `level-${String(level)}.txt`;

const writeCall = (path: string) => ({ name: "write", input: { path, content: `checked ${path}\n` } });

const checkAndCommit = (file: string) => ({
	name: "bash",
	input: {
		command: `grep -Fx 'checked ${file}' ${file} && git add ${file} && git -c user.name=Driver -c user.email=driver@example.invalid commit -qm 'Check ${file}' -- ${file}`,
	},
});

const reader = {
	name: "delegate",
	input: { name: "reader", message: readOnlyTask, model, instructionsFile: "~/reader.md" },
};

const refuse = delegate("forbidden", forbidden);

const release = {
	name: "bash",
	input: { command: "until [ -e ~/levels-release ]; do sleep 0.1; done; echo $PI_OWNED_WORK_LEVEL" },
};

const levelOf = new Map([
	[start, 1],
	[levelTwoTask, 2],
	[levelThreeTask, 3],
]);

const script = scripted({
	reply: ({ task, turn, last }) => {
		if (task === readOnlyTask) {
			return turn === 0 ? Turn.Tools({ calls: [writeCall(readOnlyFile), refuse] }) : Turn.Text({ text: "checked" });
		}

		const level = levelOf.get(task);

		if (level === undefined) {
			throw new Error(`unexpected assignment: ${task}`);
		}

		const file = fileOf(level);

		if (turn === 0) {
			return Turn.Tools({ calls: [writeCall(file)] });
		}

		if (turn === 1) {
			return Turn.Tools({ calls: [checkAndCommit(file)] });
		}

		if (turn === 2) {
			if (level === 1) {
				return Turn.Tools({ calls: [delegate("level two", levelTwoTask), reader] });
			}

			return Turn.Tools({ calls: level === 2 ? [delegate("level three", levelThreeTask)] : [refuse] });
		}

		if (turn === 3 && level === 3) {
			return Turn.Tools({ calls: [release] });
		}

		return Turn.Text({ text: level === 3 ? Str.trim(last) : "done" });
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
	readonly level: 2 | 3;
}

const scopeOf = (run: Run, { name, level }: Placed) =>
	Effect.gen(function* () {
		const { oomScoreAdj } = atLevel(level);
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
			`systemctl --user status ${rootSlice} shows the nested worker's scope ${levelThree} inside the parent's slice ${parentOf(levelTwo)}`,
		);
	});

const checkLevels = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* run.waitFor("the level-3 worker running", "1 minute", (sessions) => childNamed(sessions, "level three"));

		const levelTwo = yield* scopeOf(run, { name: "level two", level: 2 });
		const levelThree = yield* scopeOf(run, { name: "level three", level: 3 });

		yield* checkNesting(run, { levelTwo, levelThree });
		yield* fs.writeFileString(releaseFile(run), "");
	});

const settled = (run: Run, name: string) =>
	run.waitFor(`the root's wake from ${name}`, "1 minute", (sessions) =>
		Option.all({ wake: wakeNamed(sessions.root, name), child: childNamed(sessions, name) }),
	);

const hasTool = ({ tools }: Asked, wanted: string) => Arr.some(tools, (name) => Str.toLowerCase(name) === wanted);

const checkBoundaries = (run: Run) =>
	Effect.gen(function* () {
		const { wake } = yield* settled(run, "reader");
		const requests = script.asked();
		const sent = (task: string) => Arr.filter(requests, (request) => request.task === task);
		const limited = [...sent(levelThreeTask), ...sent(readOnlyTask)];
		const workers = [...sent(levelTwoTask), ...limited];

		yield* run.check(
			Arr.some(sent(start), (request) => hasTool(request, "select_work")) &&
				Arr.every(workers, (request) => !hasTool(request, "select_work")),
			"only the primary can select work",
		);

		yield* run.check(
			Arr.isReadonlyArrayNonEmpty(sent(readOnlyTask)) &&
				wake.outcome.status === "done" &&
				Arr.every(sent(readOnlyTask), (request) => !hasTool(request, "write") && !hasTool(request, "edit")),
			"the reader has no edit or write tools",
		);
		yield* run.check(
			Arr.every(limited, (request) => !hasTool(request, "delegate")) && sent(forbidden).length === 0,
			"neither the reader nor the level-three worker can delegate",
		);

		const { output } = yield* run.exec(["git", "log", "--reverse", "--format=%s"]);
		const commits = Arr.map([1, 2, 3], (level) => `Check ${fileOf(level)}`);

		yield* run.say({ commits: output });
		yield* run.check(
			Str.trim(output) === Arr.join(commits, "\n"),
			"all three levels checked and committed their edits",
		);
		yield* run.exec(["test", "!", "-f", readOnlyFile]);

		for (const level of [1, 2, 3]) {
			const file = fileOf(level);
			const stored = yield* run.exec(["git", "show", `HEAD:${file}`]);

			yield* run.check(Str.trim(stored.output) === `checked ${file}`, `HEAD holds the change to ${file}`);
		}
	});

const nestedSpend = (nested: Session) =>
	Arr.reduce(
		Arr.getSomes(Arr.map(nested.entries, (entry) => decodePriced(entry))),
		0,
		(sum, { message }) => sum + message.usage.cost.total,
	);

const checkCost = (run: Run, root: Session, nested: Session) =>
	Effect.gen(function* () {
		const label = yield* treeReader({ root: root.file, delegates: parentOf(nested.file) }).read;
		const counted = Arr.findFirst(label.delegates, ({ name }) => name === "level three");
		const spent = Num.round(nestedSpend(nested), 4);

		yield* run.say(label);
		yield* run.check(
			spent > 0 && Option.exists(counted, ({ usd }) => usd === spent),
			`the cost label counts the level-3 worker's $${String(spent)} (it shows ${Option.match(counted, { onNone: () => "no entry", onSome: ({ usd }) => `$${String(usd)}` })})`,
		);
	});

const levelsSettled = (run: Run) =>
	run.waitFor("the root's wake from level two", "1 minute", (sessions) =>
		Option.all({
			root: Option.some(sessions.root),
			parentWake: wakeNamed(sessions.root, "level two"),
			parent: childNamed(sessions, "level two"),
			nested: childNamed(sessions, "level three"),
		}).pipe(
			Option.flatMap((found) =>
				Option.map(wakeNamed(found.parent.session, "level three"), (nestedWake) => ({ ...found, nestedWake })),
			),
		),
	);

const checkLevelWakes = (run: Run) =>
	Effect.gen(function* () {
		const { root, parentWake, parent, nested, nestedWake } = yield* levelsSettled(run);
		const answer = Str.trim(nestedWake.outcome.text ?? "");

		yield* run.say(parentWake);
		yield* run.say(nestedWake);
		yield* run.check(
			parentWake.outcome.status === "done" && parentWake.session === parent.session.id,
			`the root's wake names "level two" and the parent's session ${parent.session.id}, and it settled done (it names ${parentWake.session} and settled ${parentWake.outcome.status})`,
		);
		yield* run.check(
			nestedWake.outcome.status === "done" &&
				nestedWake.session === nested.session.id &&
				nested.session.id !== parent.session.id,
			`the parent's wake names "level three" and the nested worker's own session ${nested.session.id}, and it settled done (it names ${nestedWake.session} and settled ${nestedWake.outcome.status})`,
		);
		yield* run.check(
			nestedWake.outcome.status === "done" && answer === "3",
			`the worker's wake records its worker done at level 3 (it settled ${nestedWake.outcome.status} with ${answer})`,
		);
		yield* checkCost(run, root, nested.session);
	});

scenario({
	env: process.env,
	model,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			yield* plantWork(run);

			yield* run.root.prompt(start, "1 minute");
			yield* checkLevels(run);
			yield* checkLevelWakes(run);
			yield* checkBoundaries(run);
		}),
});
