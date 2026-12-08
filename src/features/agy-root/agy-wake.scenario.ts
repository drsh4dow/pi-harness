import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type ScenarioFailed, scenario } from "#devtools/driver/index.ts";
import { entryKind } from "#src/features/owned-work/index.ts";
import { framesIn, installShim, linesOf, rpcOutOf, spawnsOf } from "./frames.fixture.ts";

const lowOnlyCatalog = {
	models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low"] }],
	modes: [],
	commands: [],
	contextWindow: 1_048_576,
};

const idleMark = "IDLE_MARK_7Q";

const leafWord = "OCELOT";

const Started = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({
		type: Schema.Literals(["command-started", "delegate-started"]),
		handle: Schema.String,
		name: Schema.String,
	}),
});

const JobSettled = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({ type: Schema.Literal("job-settled"), handle: Schema.String }),
});

const Outcome = Schema.Struct({
	status: Schema.String,
	exit_code: Schema.optionalKey(Schema.Finite),
	tail: Schema.optionalKey(Schema.String),
	log: Schema.optionalKey(Schema.String),
	text: Schema.optionalKey(Schema.String),
});

const Wake = Schema.Struct({
	type: Schema.Literal("custom_message"),
	customType: Schema.Literal(entryKind),
	timestamp: Schema.String,
	details: Schema.Struct({ ref: Schema.String, kind: Schema.String, name: Schema.String, outcome: Outcome }),
});

const Handle = Schema.Struct({ ref: Schema.String, kind: Schema.String });

const Listed = Schema.Struct({
	work: Schema.Array(Schema.Struct({ ref: Schema.String, kind: Schema.String, name: Schema.String })),
});

const Peeked = Schema.Struct({
	ready: Schema.Array(Schema.String),
	running: Schema.Array(Schema.String),
	messagePending: Schema.Boolean,
	note: Schema.String,
});

const AppendedEntry = Schema.Struct({ type: Schema.String, customType: Schema.optionalKey(Schema.String) });

const RpcRecord = Schema.Struct({
	type: Schema.String,
	entry: Schema.optionalKey(AppendedEntry),
	message: Schema.optionalKey(Schema.Struct({ role: Schema.String })),
});

const Frame = Schema.Struct({ method: Schema.String });

const PromptPart = Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) });

const PromptFrame = Schema.Struct({
	method: Schema.Literal("session/prompt"),
	params: Schema.Struct({ prompt: Schema.Array(PromptPart) }),
});

const decodeStarted = Schema.decodeUnknownOption(Started);
const decodeSettled = Schema.decodeUnknownOption(JobSettled);
const decodeWake = Schema.decodeUnknownOption(Wake);
const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(RpcRecord));
const decodeFrame = Schema.decodeUnknownOption(Schema.fromJsonString(Frame));
const decodePrompt = Schema.decodeUnknownOption(Schema.fromJsonString(PromptFrame));

const startedNamed = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.findFirst(entries, (entry) =>
		Option.map(
			Option.filter(decodeStarted(entry), ({ data }) => data.name === name),
			({ data }) => data.handle,
		),
	);

const settledIn = (entries: ReadonlyArray<SessionEntry>, handle: string) =>
	Arr.some(entries, (entry) => Option.exists(decodeSettled(entry), ({ data }) => data.handle === handle));

const wakesNamed = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.filter(Arr.getSomes(Arr.map(entries, (entry) => decodeWake(entry))), ({ details }) => details.name === name);

const wakeNamed = (entries: ReadonlyArray<SessionEntry>, name: string) => Arr.head(wakesNamed(entries, name));

const readJson = <Type>(schema: Schema.Codec<Type>, file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.flatMap(fs.readFileString(file), Schema.decodeEffect(Schema.fromJsonString(schema))),
	);

interface Rpc {
	readonly line: string;
	readonly record: typeof RpcRecord.Type;
}

const rpcRecords = (run: Run) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.map(fs.readFileString(rpcOutOf(run)), (text) =>
			Arr.getSomes(
				Arr.map(linesOf(text), (line) => Option.map(decodeRecord(line), (record): Rpc => ({ line, record }))),
			),
		),
	);

const settledCount = (records: ReadonlyArray<Rpc>) =>
	Arr.filter(records, ({ record }) => record.type === "agent_settled").length;

const lastOf = (records: ReadonlyArray<Rpc>, type: string) =>
	Option.getOrElse(
		Arr.findLastIndex(records, ({ record }) => record.type === type),
		() => -1,
	);

const isIdle = (records: ReadonlyArray<Rpc>) => lastOf(records, "agent_settled") > lastOf(records, "agent_start");

const isWake = (name: string) => (rpc: Rpc) =>
	Str.includes(name)(rpc.line) &&
	((rpc.record.type === "entry_appended" &&
		rpc.record.entry?.type === "custom_message" &&
		rpc.record.entry.customType === entryKind) ||
		(rpc.record.type === "message_start" && rpc.record.message?.role === "custom"));

const viaOf = ({ record }: Rpc) => (record.type === "entry_appended" ? "agent_before_settle" : "idle follow-up");

const deliveryOf = (records: ReadonlyArray<Rpc>, name: string) =>
	Option.flatMap(Arr.findFirstIndex(records, isWake(name)), (index) =>
		Option.map(Arr.get(records, index), (rpc) => ({
			via: viaOf(rpc),
			settledBefore: settledCount(Arr.take(records, index)),
		})),
	);

const promptTexts = (run: Run) =>
	Effect.map(framesIn(run, "out"), (lines) =>
		Arr.map(Arr.getSomes(Arr.map(lines, (line) => decodePrompt(line))), ({ params }) =>
			Arr.join(Arr.getSomes(Arr.map(params.prompt, ({ text }) => Option.fromUndefinedOr(text))), "\n"),
		),
	);

const isCancel = (line: string) => Option.exists(decodeFrame(line), ({ method }) => method === "session/cancel");

const cancelFrames = (run: Run) => Effect.map(framesIn(run, "out"), (lines) => Arr.filter(lines, isCancel).length);

const polled = <Value, Failure, Services>(
	look: Effect.Effect<Value, Failure, Services>,
	done: (value: Value) => boolean,
	seconds: number,
) => Effect.repeat(look, { until: done, schedule: Schedule.spaced("500 millis"), times: seconds * 2 });

const settledAfter = (records: ReadonlyArray<Rpc>, name: string) =>
	isIdle(records) &&
	Option.exists(Arr.findFirstIndex(records, isWake(name)), (index) => lastOf(records, "agent_settled") > index);

const settledAfterWake = (run: Run, name: string) =>
	Effect.tap(
		polled(rpcRecords(run), (records) => settledAfter(records, name), 120),
		(records) => run.check(settledAfter(records, name), `the root settled after pi delivered ${name}`),
	);

const settledSoFar = (run: Run) => Effect.map(rpcRecords(run), settledCount);

const readTrimmed = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => Effect.map(fs.readFileString(file), Str.trim));

const sh = (run: Run, script: string) =>
	Effect.flatMap(run.exec(["sh", "-c", script]), ({ code, output }) =>
		Effect.as(run.check(code === 0, `${script} exits 0 (it exited ${String(code)}: ${output})`), Str.trim(output)),
	);

const listOf = (output: string) => Arr.filter(Str.split(output, "\n"), Str.isNonEmpty);

const units = (run: Run) =>
	Effect.map(sh(run, "systemctl --user list-units --plain --no-legend 'pi-ow-*' | cut -d ' ' -f 1"), listOf);

const sockets = (run: Run) => Effect.map(sh(run, 'ls "$XDG_RUNTIME_DIR"/pi-ow-*.sock 2>/dev/null || true'), listOf);

const alive = (run: Run, pid: string) =>
	Effect.map(sh(run, `kill -0 ${pid} 2>/dev/null && echo alive || echo gone`), (state) => state === "alive");

const rootUnitOf = (cgroup: string) =>
	Option.getOrElse(
		Option.map(Str.match(/pi-ow-[0-9a-f]+(?=[.-])/u)(cgroup), ([unit]) => unit),
		() => "no pi-ow unit",
	);

const steps = (lines: ReadonlyArray<string>) => Arr.join(lines, "\n");

const startIdleNap = (out: string) =>
	steps([
		"This is a scripted test of ow. Follow it exactly and do nothing else.",
		"Make exactly one run_command call, once, with this command line:",
		`printenv PI_OWNED_WORK_SOCK > ${out}/sock.txt && ow watch --name idle-nap -- 'sleep 60; echo ${idleMark}' > ${out}/idle-nap.json`,
		"Then end your turn at once: reply with only the word STARTED_A. Do not wait for the watch, check on it, or call any other tool.",
		"When pi later wakes you with the result of idle-nap, call no tool and reply with only the word WOKEN_A.",
	]);

const humanPrompt = "Call no tool. Reply with only the word HUMAN_OK_B.";

const watchWaitSleep = (out: string, dir: string) =>
	steps([
		"Make exactly these three run_command calls, in this order, each once, and let each finish before the next. Give calls 2 and 3 WaitMsBeforeAsync 10000.",
		`1. mkdir -p ${dir} && cd ${dir} && ow watch --name cwd-probe -- pwd -P > ${out}/cwd-probe.json`,
		`2. ow wait --timeout 30 > ${out}/wait.json`,
		"3. sleep 6",
		"Then reply with only the word MIDTURN_C. Call no other tool.",
		"When pi wakes you with the result of cwd-probe, call no tool and reply with only the word WOKEN_C.",
	]);

const delegateAndList = (out: string) =>
	steps([
		"Make exactly one run_command call, once, with this command line:",
		`ow delegate --name echo-leaf --role leaf --model mechanical --goal "Reply with a fixed word." --message "Run the command sleep 15 once with the bash tool, then reply with the single word ${leafWord} and nothing else." > ${out}/echo-leaf.json && ow ls > ${out}/ls.json`,
		"Then end your turn at once: reply with only the word DELEGATED_E. Do not wait for the delegate, check on it, or call any other tool.",
		"When pi wakes you with the answer of echo-leaf, call no tool and reply with only the word WOKEN_E.",
	]);

const startServe = (out: string) =>
	steps([
		"This is a scripted test of ow. Make exactly one run_command call, once, with this command line:",
		`ow serve --name keeper --ready SERVING -- 'echo $$ > ${out}/keeper.pid; echo SERVING; exec sleep 600' > ${out}/keeper.json`,
		"Then reply with only the word SERVING_F. Do not wait, check on it, cancel it, or call any other tool.",
	]);

const listAfterSwitch = (out: string, tag: string) =>
	steps([
		"This is a scripted test of ow. Make exactly one run_command call, once, with this command line:",
		`printenv PI_OWNED_WORK_SOCK > ${out}/sock-${tag}.txt; ow ls > ${out}/ls-${tag}.json 2> ${out}/ls-${tag}.err; echo $? > ${out}/ls-${tag}.code`,
		"Then reply with only the word LISTED_G. Call no other tool.",
	]);

const jsonOf = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const show = (value: Schema.Json) => Option.getOrElse(jsonOf(value), () => "unprintable");

const idleWake = Effect.fn("idleWake")(function* (run: Run, out: string) {
	yield* run.root.prompt(startIdleNap(out), "5 minutes");

	const atA = yield* run.waitFor("idle-nap's start entry", "30 seconds", ({ root }) =>
		Option.map(startedNamed(root.entries, "idle-nap"), (handle) => ({
			handle,
			settled: settledIn(root.entries, handle),
		})),
	);

	yield* run.check(!atA.settled, `fact a: idle-nap (${atA.handle}) still ran when the root's first turn settled`);

	const reply = yield* run.root.prompt(humanPrompt, "3 minutes");
	const afterB = yield* settledSoFar(run);
	const promptsAfterB = yield* promptTexts(run);

	const atB = yield* run.waitFor("the session after the human turn", "10 seconds", ({ root }) =>
		Option.some(settledIn(root.entries, atA.handle)),
	);

	yield* run.say(`human turn answered: ${Option.getOrElse(reply, () => "nothing")}`);
	yield* run.check(
		Option.exists(reply, Str.includes("HUMAN_OK_B")) && !atB,
		`fact a: the human prompt sent while idle got HUMAN_OK_B while idle-nap still ran (settled ${String(atB)})`,
	);

	const wake = yield* run.waitFor("idle-nap's wake", "3 minutes", ({ root }) => wakeNamed(root.entries, "idle-nap"));
	const records = yield* settledAfterWake(run, "idle-nap");
	const delivery = Option.getOrNull(deliveryOf(records, "idle-nap"));
	const prompts = yield* promptTexts(run);
	const woke = Option.getOrElse(Arr.last(prompts), () => "");
	const { outcome } = wake.details;
	const log = outcome.log ?? "no log";

	yield* run.say({ idleWake: wake, delivery, wakePrompt: woke });
	yield* run.check(
		wake.details.ref === atA.handle &&
			outcome.status === "fired" &&
			outcome.exit_code === 0 &&
			Str.includes(idleMark)(outcome.tail ?? "") &&
			outcome.log !== undefined,
		`fact a: the wake for ${atA.handle} holds exit code 0, the tail ${idleMark} and a log path (it holds ${show(outcome)})`,
	);
	yield* run.check(
		delivery?.via === "idle follow-up" && delivery.settledBefore >= afterB,
		`fact a: pi delivered idle-nap as an idle follow-up after the human turn settled (${show(delivery)}, ${String(afterB)} settles after the human turn)`,
	);
	yield* run.check(
		prompts.length === promptsAfterB.length + 1 &&
			Str.includes(idleMark)(woke) &&
			Str.includes(log)(woke) &&
			Str.includes('"exit_code":0')(woke),
		`fact a: one new session/prompt frame, sent with no prompt from the driver, carries the exit code, the tail and ${log} (frames ${String(promptsAfterB.length)} then ${String(prompts.length)})`,
	);
});

const midTurn = Effect.fn("midTurn")(function* (
	run: Run,
	{ out, project }: { readonly out: string; readonly project: string },
) {
	const fs = yield* FileSystem.FileSystem;
	const dir = `${project}/cwd-probe`;
	const before = yield* settledSoFar(run);

	yield* run.root.prompt(watchWaitSleep(out, dir), "5 minutes");

	const started = yield* readJson(Handle, `${out}/cwd-probe.json`);
	const waited = yield* readJson(Peeked, `${out}/wait.json`);
	const { mtime } = yield* fs.stat(`${out}/wait.json`);

	const waitedAt = Option.getOrElse(
		Option.map(mtime, (at) => at.getTime()),
		() => Number.POSITIVE_INFINITY,
	);

	const { wake, wakes } = yield* run.waitFor("cwd-probe's wake", "30 seconds", ({ root }) => {
		const all = wakesNamed(root.entries, "cwd-probe");

		return Option.map(Arr.head(all), (first) => ({ wake: first, wakes: all.length }));
	});

	const records = yield* rpcRecords(run);
	const delivery = Option.getOrNull(deliveryOf(records, "cwd-probe"));
	const prompts = yield* promptTexts(run);
	const cancels = yield* cancelFrames(run);
	const tail = Str.trim(wake.details.outcome.tail ?? "");

	yield* run.say({ started, waited, cwdWake: wake, delivery, cancels });
	yield* run.check(
		wake.details.ref === started.ref && tail === dir && dir !== project,
		`fact b: the watch started after cd ${dir} printed that folder, not pi's ${project} (tail ${tail})`,
	);
	yield* run.check(
		Arr.contains(waited.ready, started.ref),
		`fact c: ow wait listed ${started.ref} in ready (${show(waited)})`,
	);
	yield* run.check(
		wakes === 1 && waitedAt < Date.parse(wake.timestamp),
		`fact c: after ow wait answered, ${started.ref} still arrived once as an owned-work wake (${String(wakes)} wakes at ${wake.timestamp}, wait.json written at ${String(waitedAt)})`,
	);
	yield* run.check(
		delivery?.via === "agent_before_settle" && delivery.settledBefore === before,
		`fact d: pi delivered cwd-probe at agent_before_settle before the turn settled (${show(delivery)}, ${String(before)} settles before the prompt)`,
	);
	yield* run.check(
		Arr.some(prompts, Str.includes(`"ref":"${started.ref}"`)),
		`fact d: a session/prompt frame carried ${started.ref}'s result to the same agy session`,
	);
	yield* run.check(cancels === 0, `fact d: pi sent no session/cancel frame (${String(cancels)})`);
});

const delegated = Effect.fn("delegated")(function* (run: Run, out: string) {
	yield* run.root.prompt(delegateAndList(out), "5 minutes");

	const started = yield* readJson(Handle, `${out}/echo-leaf.json`);
	const listed = yield* readJson(Listed, `${out}/ls.json`);
	const wake = yield* run.waitFor("echo-leaf's wake", "6 minutes", ({ root }) => wakeNamed(root.entries, "echo-leaf"));
	const records = yield* settledAfterWake(run, "echo-leaf");
	const prompts = yield* promptTexts(run);
	const { outcome } = wake.details;

	yield* run.say({ started, listed, leafWake: wake, delivery: Option.getOrNull(deliveryOf(records, "echo-leaf")) });
	yield* run.check(
		started.kind === "delegate" &&
			Arr.some(
				listed.work,
				({ ref, kind, name }) => ref === started.ref && kind === "delegate" && name === "echo-leaf",
			),
		`fact e: ow delegate started ${started.ref} and ow ls listed it as the live delegate echo-leaf (${show(listed)})`,
	);
	yield* run.check(
		wake.details.ref === started.ref && outcome.status === "done" && Str.includes(leafWord)(outcome.text ?? ""),
		`fact e: the root woke with echo-leaf's answer ${leafWord} (${show(outcome)})`,
	);
	yield* run.check(
		Arr.some(prompts, (text) => Str.includes(`"ref":"${started.ref}"`)(text) && Str.includes(leafWord)(text)),
		`fact e: a session/prompt frame carried ${started.ref}'s answer to agy`,
	);
});

const shutdownCleans = Effect.fn("shutdownCleans")(function* (run: Run, out: string) {
	const rootSocket = yield* readTrimmed(`${out}/sock.txt`);
	const unitsBefore = yield* units(run);
	const socketsBefore = yield* sockets(run);

	yield* run.check(
		Arr.contains(socketsBefore, rootSocket),
		`the root's agy got PI_OWNED_WORK_SOCK ${rootSocket}, a socket pi listens on (${Arr.join(socketsBefore, ", ")})`,
	);

	const during = yield* Effect.scoped(
		Effect.gen(function* () {
			const keeper = yield* run.spawn({ name: "keeper", providers: {} });

			yield* keeper.prompt(startServe(out), "5 minutes");

			const served = yield* readJson(Handle, `${out}/keeper.json`);
			const pid = yield* readTrimmed(`${out}/keeper.pid`);

			const running = yield* alive(run, pid);
			const cgroup = yield* sh(run, `cat /proc/${pid}/cgroup`);
			const unitsNow = yield* units(run);
			const socketsNow = yield* sockets(run);
			const root = rootUnitOf(cgroup);

			return {
				served,
				pid,
				alive: running,
				cgroup,
				root,
				units: Arr.filter(Arr.difference(unitsNow, unitsBefore), Str.startsWith(root)),
				sockets: Arr.difference(socketsNow, socketsBefore),
			};
		}),
	);

	yield* run.say({ whileServing: during });
	yield* run.check(
		during.served.kind === "serve" &&
			during.alive &&
			Arr.isArrayNonEmpty(during.units) &&
			during.sockets.length === 1,
		`fact f: while keeper served, its process ${during.pid} ran in ${during.cgroup}, the keeper session added units of ${during.root} (${Arr.join(during.units, ", ")}) and one control socket (${Arr.join(during.sockets, ", ")})`,
	);

	const look = Effect.all({
		units: Effect.map(units(run), (now) => Arr.filter(Arr.difference(now, unitsBefore), Str.startsWith(during.root))),
		sockets: Effect.map(sockets(run), (now) => Arr.intersection(now, during.sockets)),
		alive: alive(run, during.pid),
	});

	const after = yield* polled(
		look,
		(left) => !Arr.isArrayNonEmpty(left.units) && !Arr.isArrayNonEmpty(left.sockets) && !left.alive,
		60,
	);

	yield* run.say({ afterShutdown: after });
	yield* run.check(
		!Arr.isArrayNonEmpty(after.units),
		`fact f: no unit of ${during.root} that the keeper session added remains (${Arr.join(after.units, ", ")})`,
	);
	yield* run.check(
		!Arr.isArrayNonEmpty(after.sockets),
		`fact f: the keeper session's control socket is gone (${Arr.join(after.sockets, ", ")})`,
	);
	yield* run.check(!after.alive, `fact f: the serve's process ${during.pid} is gone`);
});

const liveAcpShims = Effect.fn("liveAcpShims")(function* (run: Run) {
	const spawns = yield* spawnsOf(run);
	const acp = Arr.filter(spawns, Str.includes(" acp "));
	const pids = Arr.map(acp, (line) => Str.split(line, " ")[0] ?? "");

	return yield* Effect.filter(pids, (pid) => alive(run, pid));
});

const countOf = (lines: ReadonlyArray<string>, method: string) =>
	Arr.filter(lines, (line) => Option.exists(decodeFrame(line), (frame) => frame.method === method)).length;

const sessionFrames = (run: Run) =>
	Effect.map(framesIn(run, "out"), (lines) => ({
		new: countOf(lines, "session/new"),
		load: countOf(lines, "session/load"),
	}));

const listening = (run: Run, socket: string) =>
	Effect.map(
		sh(run, `ss -xlH | grep -qF '${socket} ' && echo listening || echo absent`),
		(state) => state === "listening",
	);

const promptedIn = (entries: ReadonlyArray<SessionEntry>, marker: string) =>
	Arr.some(entries, (entry) => Option.exists(jsonOf(entry), Str.includes(marker)));

interface Switch {
	readonly tag: "new" | "resume";
	readonly switched: Effect.Effect<void, ScenarioFailed>;
	readonly landsInFirst: boolean;
}

const listedAfter = Effect.fn("listedAfter")(function* (
	run: Run,
	{ out, socket }: { readonly out: string; readonly socket: string },
	{ tag, switched, landsInFirst }: Switch,
) {
	const shimsBefore = yield* liveAcpShims(run);
	const framesBefore = yield* sessionFrames(run);

	yield* switched.pipe(
		Effect.timeoutOrElse({
			duration: "60 seconds",
			orElse: () => run.check(false, `/${tag}: pi switched session within 60 s`),
		}),
	);

	const listeningAfterSwitch = yield* listening(run, socket);

	yield* run.root.prompt(listAfterSwitch(out, tag), "5 minutes");

	const seen = yield* readTrimmed(`${out}/sock-${tag}.txt`);
	const code = yield* readTrimmed(`${out}/ls-${tag}.code`);
	const stderr = yield* readTrimmed(`${out}/ls-${tag}.err`);
	const listed = yield* readJson(Listed, `${out}/ls-${tag}.json`);
	const shimsAfter = yield* liveAcpShims(run);
	const framesAfter = yield* sessionFrames(run);

	const first = yield* run.waitFor(`the first session after /${tag}`, "10 seconds", ({ root }) =>
		Option.some({ file: root.file, holds: promptedIn(root.entries, `ls-${tag}.json`) }),
	);

	const agy = {
		liveAcpShimsBefore: shimsBefore,
		liveAcpShimsAfter: shimsAfter,
		sessionNewFrames: framesAfter.new - framesBefore.new,
		sessionLoadFrames: framesAfter.load - framesBefore.load,
	};

	yield* run.say({ [tag]: { seen, code, stderr, listed, listeningAfterSwitch, agy, first } });
	yield* run.check(
		first.holds === landsInFirst,
		`/${tag}: the ow ls prompt landed in the first session ${first.file} only if the switch went back to it (it landed there: ${String(first.holds)})`,
	);
	yield* run.check(
		listeningAfterSwitch,
		`/${tag}: pi listened on ${socket} right after the switch, before the prompt`,
	);
	yield* run.check(seen === socket, `/${tag}: agy's PI_OWNED_WORK_SOCK is still ${socket} (it read ${seen})`);
	yield* run.check(
		code === "0" && listed.work.length === 0,
		`/${tag}: ow ls exited 0 with no live work (exit ${code}, stderr ${stderr}, reply ${show(listed)})`,
	);
});

const sessionSwitches = Effect.fn("sessionSwitches")(function* (run: Run, out: string) {
	const socket = yield* readTrimmed(`${out}/sock.txt`);
	const firstFile = yield* run.waitFor("the root's session file", "10 seconds", ({ root }) => Option.some(root.file));

	yield* listedAfter(run, { out, socket }, { tag: "new", switched: run.root.newSession, landsInFirst: false });
	yield* listedAfter(
		run,
		{ out, socket },
		{ tag: "resume", switched: run.root.switchSession(firstFile), landsInFirst: true },
	);
});

scenario({
	env: process.env,
	model: "antigravity/gemini-4-neon",
	files: () => ({ ".pi/agent/antigravity/catalog.json": lowOnlyCatalog }),
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const project = yield* sh(run, "pwd -P");
			const out = `${project}/ow-out`;

			yield* fs.makeDirectory(out, { recursive: true });
			yield* installShim(run);
			yield* run.exec(["git", "init", "-q"]);
			yield* idleWake(run, out);
			yield* midTurn(run, { out, project });
			yield* delegated(run, out);
			yield* run.say({ sessionCancelFrames: yield* cancelFrames(run) });
			yield* shutdownCleans(run, out);
			yield* sessionSwitches(run, out);
		}),
});
