import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#devtools/driver/index.ts";

class Unseen extends Schema.TaggedError<Unseen, { readonly brand: unique symbol }>()("Unseen", {
	message: Schema.String,
}) {}

interface Delegate {
	readonly name: string;
	readonly word: string;
	readonly goal: string;
	readonly message: string;
}

const quick: Delegate = {
	name: "fan-a",
	word: "ALPACA",
	goal: "Answer at once with a fixed word.",
	message: "Run no tools. Reply with the single word ALPACA and nothing else.",
};

const slow: Delegate = {
	name: "fan-b",
	word: "BISON",
	goal: "Answer with a fixed word after a command that runs past 180 seconds.",
	message:
		"Run the command `sleep 200` once with the bash tool, in the foreground, without a timeout argument, and wait for it to finish. Then reply with the single word BISON and nothing else.",
};

const delegates = [quick, slow] as const;

const hcDefaultWaitMs = 180_000;

const quoted = (text: string) => `'${Str.replaceAll("'", String.raw`'\''`)(text)}'`;

interface Paths {
	readonly owSpawn: string;
	readonly project: string;
	readonly out: string;
}

const orchestrator = ({ owSpawn, project, out }: Paths) => {
	const spawn = ({ name, goal, message }: Delegate) =>
		`hc run --bg --json --name ${name} -- ${owSpawn} --role leaf --model mechanical --cwd ${quoted(project)} --goal ${quoted(goal)} --message ${quoted(message)} >${out}/${name}.run.json 2>&1`;

	const read = ({ name }: Delegate) => `hc read ${name} | grep "^ow-spawn:" >${out}/${name}.read.txt 2>&1`;

	return Arr.join(
		[
			"#!/bin/sh",
			...Arr.map(delegates, spawn),
			"while :; do",
			`\thc wait --children all --timeout 120 --json >${out}/wait.json 2>&1`,
			`\tcat ${out}/wait.json >>${out}/waits.jsonl`,
			`\tgrep -q '"reason":"timeout"' ${out}/wait.json || break`,
			"done",
			...Arr.map(delegates, read),
			"",
		],
		"\n",
	);
};

const Child = Schema.Struct({ ended: Schema.Boolean, exit_code: Schema.NullOr(Schema.Finite) });

const Waited = Schema.Struct({ reason: Schema.String, children: Schema.Array(Child) });

const Terminal = Schema.Struct({
	name: Schema.String,
	exit_code: Schema.NullOr(Schema.Finite),
	created_ms: Schema.Finite,
	finished_ms: Schema.NullOr(Schema.Finite),
	labels: Schema.Record(Schema.String, Schema.String),
});

const decodeWaited = Schema.decodeUnknownOption(Schema.fromJsonString(Waited));

const decodeTerminal = Schema.decodeUnknownOption(Schema.fromJsonString(Terminal));

const found = <Value>(value: Option.Option<Value>, message: string) =>
	Effect.mapError(Effect.fromOption(value), () => Unseen.make({ message }));

const sh = (run: Run, script: string) =>
	Effect.flatMap(run.exec(["sh", "-c", script]), ({ code, output }) =>
		Effect.as(run.check(code === 0, `${script} exits 0 (it exited ${String(code)}: ${output})`), Str.trim(output)),
	);

const units = (run: Run) =>
	Effect.map(sh(run, "systemctl --user list-units --plain --no-legend 'pi-ow-*' | cut -d ' ' -f 1"), (output) =>
		Arr.filter(Str.split(output, "\n"), Str.isNonEmpty),
	);

const unitsOf = (all: ReadonlyArray<string>, agentKey: string) => Arr.filter(all, Str.includes(`-${agentKey}`));

interface Process {
	readonly pid: string;
	readonly ppid: string;
	readonly args: string;
}

const processOf = (line: string): Option.Option<Process> =>
	Option.map(
		Option.fromNullishOr(/^\s*(?<pid>\d+)\s+(?<ppid>\d+)\s(?<args>.*)$/u.exec(line)),
		([, pid = "", ppid = "", args = ""]) => ({
			pid,
			ppid,
			args,
		}),
	);

const processes = (run: Run) =>
	Effect.map(sh(run, "ps -eo pid=,ppid=,args="), (output) =>
		Arr.getSomes(Arr.map(Str.split(output, "\n"), processOf)),
	);

const treeOf = (all: ReadonlyArray<Process>, isRoot: (process: Process) => boolean) => {
	const pids = new Set(Arr.map(Arr.filter(all, isRoot), ({ pid }) => pid));
	let added = Arr.filter(all, ({ pid, ppid }) => pids.has(ppid) && !pids.has(pid));

	while (Arr.isArrayNonEmpty(added)) {
		Arr.forEach(added, ({ pid }) => {
			pids.add(pid);
		});
		added = Arr.filter(all, ({ pid, ppid }) => pids.has(ppid) && !pids.has(pid));
	}

	return Arr.filter(all, ({ pid }) => pids.has(pid));
};

const isDelegatePi = ({ args }: Process) => Str.includes("--session-dir")(args);

interface Marks {
	readonly session: string;
	readonly folder: string;
}

const isInRun =
	({ session, folder }: Marks) =>
	({ args }: Process) =>
		Str.includes(session)(args) || Str.includes(folder)(args);

const whileSlowSleeps = (run: Run, marks: Marks) =>
	Effect.gen(function* () {
		const tree = yield* Effect.filterOrFail(
			Effect.map(processes(run), (all) => treeOf(all, isInRun(marks))),
			Arr.some(({ args }) => args === "sleep 200"),
			() => Unseen.make({ message: "fan-b's `sleep 200` never ran in the run's terminal core within 6 minutes" }),
		).pipe(Effect.retry({ schedule: Schedule.spaced("3 seconds"), times: 120 }));

		const mcp = Arr.filter(tree, (process) => !isDelegatePi(process) && /mcp/iu.test(process.args));

		yield* run.say({ processesWhileFanBSleeps: Arr.map(tree, ({ pid, ppid, args }) => `${pid} ${ppid} ${args}`) });
		yield* run.check(
			Arr.some(tree, isDelegatePi) && !Arr.isArrayNonEmpty(mcp),
			`a pi delegate runs and no other process of the run names mcp (${Arr.join(
				Arr.map(mcp, ({ args }) => args),
				"; ",
			)})`,
		);
	});

const terminal = (run: Run, name: string) =>
	Effect.flatMap(sh(run, `hc get ${name} --json`), (output) =>
		found(decodeTerminal(output), `hc get ${name} prints a terminal (it printed ${output})`),
	);

const waits = 13;

const ended = (run: Run, name: string) =>
	Effect.filterOrFail(
		run.exec(["hc", "wait", name, "--timeout", "50", "--json"]),
		({ output }) => !Str.includes('"reason":"timeout"')(output),
		() => Unseen.make({ message: `${name} still ran after ${String(waits)} waits of 50 s` }),
	).pipe(Effect.retry({ times: waits - 1 }));

const answered = (run: Run, out: string, { name, word }: Delegate) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const read = yield* fs.readFileString(`${out}/${name}.read.txt`);
		const spawnLines = Arr.filter(Str.split(read, "\n"), Str.startsWith("ow-spawn: "));
		const last = Option.getOrElse(Arr.last(spawnLines), () => "none");

		const file = yield* found(
			Option.fromNullishOr(/^ow-spawn: answered answer=(?<file>\S+)$/u.exec(last)?.[1]),
			`${name}'s last ow-spawn line reads "ow-spawn: answered answer=<file>" (it reads ${last})`,
		);

		const text = yield* fs.readFileString(file);
		const answer = Str.trim(text);
		const others = Arr.filter(delegates, (other) => other.word !== word && Str.includes(other.word)(answer));

		yield* run.say({ delegate: name, line: last, answer });
		yield* run.check(
			Str.includes(word)(answer) && !Arr.isArrayNonEmpty(others),
			`${name}'s answer holds ${word} and no other delegate's word (it reads ${answer})`,
		);
	});

const collected = (run: Run, out: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const written = yield* fs.readFileString(`${out}/waits.jsonl`);
		const lines = Arr.filter(Str.split(written, "\n"), Str.isNonEmpty);
		const replies = Arr.getSomes(Arr.map(lines, (line) => decodeWaited(line)));
		const timeouts = Arr.filter(replies, ({ reason }) => reason === "timeout").length;

		const last = yield* found(
			Arr.last(replies),
			`the orchestrator's hc wait printed JSON (${Arr.join(lines, "\n")})`,
		);

		const exits = Arr.map(last.children, ({ ended: done, exit_code }) => `${String(done)}/${String(exit_code)}`);

		yield* run.say({ timeouts, lastWait: Option.getOrElse(Arr.last(lines), () => "") });
		yield* run.check(timeouts >= 1, `the orchestrator waited again after a timeout (${String(timeouts)} timeouts)`);
		yield* run.check(
			last.reason === "children" && exits.length === 2 && Arr.every(exits, (exit) => exit === "true/0"),
			`hc wait --children all ends with both delegates exited 0 (reason ${last.reason}, ended/exit ${Arr.join(exits, ", ")})`,
		);
		yield* Effect.forEach(delegates, (delegate) => answered(run, out, delegate));
	});

const tookMs = (end: typeof Terminal.Type) => (end.finished_ms ?? end.created_ms) - end.created_ms;

const timed = (run: Run) =>
	Effect.gen(function* () {
		const [quickEnd, slowEnd] = yield* Effect.all([terminal(run, quick.name), terminal(run, slow.name)]);

		yield* run.say({ wallMs: { [quick.name]: tookMs(quickEnd), [slow.name]: tookMs(slowEnd) } });
		yield* run.check(
			quickEnd.exit_code === 0 && slowEnd.exit_code === 0,
			`both delegate terminals exited 0 (${String(quickEnd.exit_code)}, ${String(slowEnd.exit_code)})`,
		);
		yield* run.check(tookMs(slowEnd) > hcDefaultWaitMs, `fan-b ran past 180 s (${String(tookMs(slowEnd))} ms)`);

		return Arr.map([quickEnd, slowEnd], ({ labels }) => labels["ow.agent"] ?? "none");
	});

const noMcpConfig = (run: Run, { project, folder }: { readonly project: string; readonly folder: string }) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const configs = [`${run.home}/.pi/agent/mcp.json`, `${project}/.pi/mcp.json`];
		const present = yield* Effect.filter(configs, (file) => fs.exists(file));
		const probes = yield* fs.readDirectory(`${folder}/probe`);
		const probed = yield* Effect.forEach(probes, (file) => fs.readFileString(`${folder}/probe/${file}`));
		const sent = Arr.join(probed, "\n");

		yield* run.check(
			!Arr.isArrayNonEmpty(present),
			`no mcp.json configures pi in the run (${Arr.join(present, ", ")})`,
		);
		yield* run.check(
			Str.includes(slow.word)(sent) && !Str.includes("mcp__")(sent),
			"the delegates' provider requests reached the probe and offer no mcp__ tool",
		);
	});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = Str.replace(/\/home$/u, "")(run.home);
			const out = `${folder}/fan-out`;
			const project = yield* sh(run, "pwd");
			const session = yield* sh(run, 'printf %s "$HC_SESSION"');
			const before = yield* units(run);

			yield* sh(run, "git init -q -b main && echo scratch >README.md && git add . && git commit -qm start");
			yield* fs.makeDirectory(out, { recursive: true });
			yield* fs.writeFileString(
				`${out}/orchestrator.sh`,
				orchestrator({ owSpawn: `${run.agentDir}/bin/ow-spawn`, project, out }),
			);
			yield* sh(run, `hc run --bg --json --name fan-parent -- sh ${out}/orchestrator.sh`);
			yield* whileSlowSleeps(run, { session, folder });

			const slowTerminal = yield* terminal(run, slow.name);
			const slowKey = slowTerminal.labels["ow.agent"] ?? "none";
			const listed = yield* units(run);
			const during = unitsOf(listed, slowKey);

			yield* run.say({ fanBUnitsWhileItSleeps: during });
			yield* run.check(
				Arr.isArrayNonEmpty(during),
				`fan-b runs in a pi-ow systemd unit named for its agent key ${slowKey}`,
			);
			yield* ended(run, "fan-parent");
			yield* collected(run, out);

			const keys = yield* timed(run);

			yield* noMcpConfig(run, { project, folder });

			const after = yield* units(run);
			const left = Arr.flatMap(keys, (key) => unitsOf(after, key));

			yield* run.say({
				unitsAdded: Arr.difference(after, before),
				unitsRemoved: Arr.difference(before, after),
				delegateUnitsLeft: left,
			});
			yield* run.check(
				!Arr.isArrayNonEmpty(left),
				`no pi-ow unit of either delegate is left (${Arr.join(left, ", ")})`,
			);
		}),
});
