import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type ScenarioFailed, jobsSettled, scenario, wakesWith } from "#devtools/driver/index.ts";
import { installShim, spawnsOf, unitsOf } from "#src/features/agy/agy.fixture.ts";
import { modelsOf, settledAll } from "#src/features/agy/launch.fixture.ts";
import { linesOf } from "#src/primitives/text.ts";
import {
	deliveryOf,
	promptTexts,
	rootAcps,
	rpcRecords,
	sentCount,
	settledAfterWake,
	settledCount,
	sh,
} from "./frames.fixture.ts";
import {
	delegateAndList,
	idleMark,
	listAfterSwitch,
	startIdleNap,
	startServe,
	watchWaitSleep,
	workerWord,
} from "./ow-prompts.fixture.ts";

const Outcome = Schema.Struct({
	status: Schema.String,
	exit_code: Schema.optionalKey(Schema.Finite),
	tail: Schema.optionalKey(Schema.String),
	text: Schema.optionalKey(Schema.String),
});

const Details = Schema.Struct({ ref: Schema.String, kind: Schema.String, name: Schema.String, outcome: Outcome });

const Handle = Schema.Struct({ ref: Schema.String, kind: Schema.String });

const Listed = Schema.Struct({
	work: Schema.Array(Schema.Struct({ ref: Schema.String, kind: Schema.String, name: Schema.String })),
});

const Peeked = Schema.Struct({ ready: Schema.Array(Schema.String), running: Schema.Array(Schema.String) });

const wakesIn = wakesWith(Details);

const wakesNamed = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.filter(wakesIn(entries), ({ details }) => details.name === name);

const settledIn = (entries: ReadonlyArray<SessionEntry>, handle: string) =>
	Arr.some(jobsSettled(entries), ({ data }) => data.handle === handle);

const readJson = <Type>(schema: Schema.Codec<Type>, file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.flatMap(fs.readFileString(file), Schema.decodeEffect(Schema.fromJsonString(schema))),
	);

const readTrimmed = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => Effect.map(fs.readFileString(file), Str.trim));

const jsonOf = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const claim = (ok: boolean, said: string) => ({ ok, said });

type Claim = ReturnType<typeof claim>;

const refs = (work: ReadonlyArray<{ readonly ref: string }>) =>
	Arr.join(
		Arr.map(work, ({ ref }) => ref),
		", ",
	);

const polled = <Value, Failure, Services>(
	look: Effect.Effect<Value, Failure, Services>,
	done: (value: Value) => boolean,
	within: Duration.Input,
) =>
	look.pipe(
		Effect.repeat({ until: done, schedule: Schedule.spaced("500 millis") }),
		Effect.timeoutOrElse({ duration: within, orElse: () => look }),
	);

const promptsNow = (run: Run) => Effect.map(rootAcps(run), promptTexts);

const settledAfter = (run: Run, name: string) => polled(rpcRecords(run), settledAfterWake(name), "3 minutes");

const viaOf = (delivery: Option.Option<{ readonly via: string }>) =>
	delivery.pipe(
		Option.map(({ via }) => via),
		Option.getOrElse(() => "not delivered"),
	);

const idleWake = Effect.fn("idleWake")(function* (run: Run, out: string) {
	yield* run.root.prompt(startIdleNap(out), "5 minutes");

	const started = yield* readJson(Handle, `${out}/idle-nap.json`);

	const settledAtEnd = yield* run.waitFor("the root's session", "10 seconds", ({ root }) =>
		Option.some(settledIn(root.entries, started.ref)),
	);

	const promptsBefore = yield* promptsNow(run);

	const wake = yield* run.waitFor("idle-nap's wake", "3 minutes", ({ root }) =>
		Arr.head(wakesNamed(root.entries, "idle-nap")),
	);

	const records = yield* settledAfter(run, "idle-nap");
	const via = viaOf(deliveryOf("idle-nap")(records));
	const prompts = yield* promptsNow(run);
	const woke = Option.getOrElse(Arr.last(prompts), () => "");
	const { outcome } = wake.details;

	yield* run.say({ idleWake: wake, via, wakePrompt: woke });

	return [
		claim(!settledAtEnd, `idle-nap (${started.ref}) still ran when the root's first turn settled`),
		claim(
			wake.details.ref === started.ref &&
				outcome.status === "fired" &&
				outcome.exit_code === 0 &&
				Str.includes(idleMark)(outcome.tail ?? ""),
			`the wake for ${started.ref} holds exit code 0 and the tail ${idleMark} (status ${outcome.status}, exit ${String(outcome.exit_code)}, tail ${outcome.tail ?? "none"})`,
		),
		claim(via === "idle follow-up", `pi delivered idle-nap to the idle root as a follow-up (${via})`),
		claim(
			prompts.length === promptsBefore.length + 1 &&
				Str.includes(idleMark)(woke) &&
				Str.includes(`"ref":"${started.ref}"`)(woke),
			`pi sent one new session/prompt frame, with no prompt from the driver, carrying ${started.ref}'s result (frames ${String(promptsBefore.length)} then ${String(prompts.length)})`,
		),
	];
});

const cancelsNow = (run: Run) => Effect.map(rootAcps(run), sentCount("session/cancel"));

const midTurn = Effect.fn("midTurn")(function* (
	run: Run,
	{ out, project }: { readonly out: string; readonly project: string },
) {
	const fs = yield* FileSystem.FileSystem;
	const dir = `${project}/cwd-probe`;
	const recordsBefore = yield* rpcRecords(run);
	const before = settledCount(recordsBefore);

	yield* run.root.prompt(watchWaitSleep({ out, dir }), "5 minutes");

	const started = yield* readJson(Handle, `${out}/cwd-probe.json`);
	const waited = yield* readJson(Peeked, `${out}/wait.json`);
	const { mtime } = yield* fs.stat(`${out}/wait.json`);

	const waitedAt = mtime.pipe(
		Option.map((at) => at.getTime()),
		Option.getOrElse(() => Number.POSITIVE_INFINITY),
	);

	const { wake, wakes } = yield* run.waitFor("cwd-probe's wake", "30 seconds", ({ root }) => {
		const all = wakesNamed(root.entries, "cwd-probe");

		return Option.map(Arr.head(all), (first) => ({ wake: first, wakes: all.length }));
	});

	const records = yield* rpcRecords(run);
	const delivery = deliveryOf("cwd-probe")(records);
	const via = viaOf(delivery);

	const settledBefore = delivery.pipe(
		Option.map((found) => found.settledBefore),
		Option.getOrElse(() => -1),
	);

	const prompts = yield* promptsNow(run);
	const cancels = yield* cancelsNow(run);
	const tail = Str.trim(wake.details.outcome.tail ?? "");

	yield* run.say({ started, waited, cwdWake: wake, via, settledBefore, cancels });

	return [
		claim(
			wake.details.ref === started.ref && tail === dir && dir !== project,
			`the watch started after cd ${dir} printed that folder, not pi's ${project} (tail ${tail})`,
		),
		claim(
			Arr.contains(waited.ready, started.ref),
			`ow wait listed ${started.ref} in ready (ready ${Arr.join(waited.ready, ", ")})`,
		),
		claim(
			wakes === 1 && waitedAt < Date.parse(wake.timestamp),
			`after ow wait answered, ${started.ref} still reached the root once (${String(wakes)} wakes at ${wake.timestamp}, wait.json written at ${String(waitedAt)})`,
		),
		claim(
			via === "agent_before_settle" && settledBefore === before,
			`pi delivered cwd-probe at agent_before_settle before the turn settled (${via} after ${String(settledBefore)} settles, ${String(before)} before the prompt)`,
		),
		claim(
			Arr.some(prompts, Str.includes(`"ref":"${started.ref}"`)),
			`a session/prompt frame carried ${started.ref}'s result to agy`,
		),
		claim(cancels === 0, `pi sent no session/cancel frame (${String(cancels)})`),
	];
});

const delegated = Effect.fn("delegated")(function* (run: Run, out: string) {
	yield* run.root.prompt(delegateAndList(out), "5 minutes");

	const started = yield* readJson(Handle, `${out}/echo-worker.json`);
	const listed = yield* readJson(Listed, `${out}/ls.json`);

	const wake = yield* run.waitFor("echo-worker's wake", "6 minutes", ({ root }) =>
		Arr.head(wakesNamed(root.entries, "echo-worker")),
	);

	const records = yield* settledAfter(run, "echo-worker");
	const prompts = yield* promptsNow(run);
	const launches = yield* settledAll(run, { "echo-worker": 1 });
	const models = Arr.flatMap(launches, modelsOf);
	const { outcome } = wake.details;

	yield* run.say({ started, listed, workerWake: wake, via: viaOf(deliveryOf("echo-worker")(records)) });

	return [
		claim(
			started.kind === "delegate" &&
				Arr.some(
					listed.work,
					({ ref, kind, name }) => ref === started.ref && kind === "delegate" && name === "echo-worker",
				),
			`ow delegate started ${started.ref} and ow ls listed it as the live delegate echo-worker (ls listed ${refs(listed.work)})`,
		),
		claim(
			Arr.isReadonlyArrayNonEmpty(models) &&
				Arr.every(models, (model) => /^ultra-[ab]\/claude-opus-5-5$/u.test(model)),
			`the agy root requested opus and ran the worker on Claude Opus 5.5 (${Arr.join(models, ", ")})`,
		),
		claim(
			wake.details.ref === started.ref && outcome.status === "done" && Str.includes(workerWord)(outcome.text ?? ""),
			`the root woke with echo-worker's answer ${workerWord} (status ${outcome.status}, text ${outcome.text ?? "none"})`,
		),
		claim(
			Arr.some(prompts, (text) => Str.includes(`"ref":"${started.ref}"`)(text) && Str.includes(workerWord)(text)),
			`a session/prompt frame carried ${started.ref}'s answer to agy`,
		),
	];
});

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
	yield* switched;

	const listeningAfterSwitch = yield* listening(run, socket);

	yield* run.root.prompt(listAfterSwitch({ out, tag }), "5 minutes");

	const seen = yield* readTrimmed(`${out}/sock-${tag}.txt`);
	const code = yield* readTrimmed(`${out}/ls-${tag}.code`);
	const listed = yield* readJson(Listed, `${out}/ls-${tag}.json`);

	const first = yield* run.waitFor(`the first session after /${tag}`, "10 seconds", ({ root }) =>
		Option.some({ file: root.file, holds: promptedIn(root.entries, `ls-${tag}.json`) }),
	);

	yield* run.say({ [tag]: { seen, code, listed, listeningAfterSwitch, first } });

	return [
		claim(
			first.holds === landsInFirst,
			`/${tag}: the ow ls prompt landed in the first session ${first.file} only if the switch went back to it (it landed there: ${String(first.holds)})`,
		),
		claim(listeningAfterSwitch, `/${tag}: pi listened on ${socket} right after the switch, before the prompt`),
		claim(seen === socket, `/${tag}: agy's PI_OWNED_WORK_SOCK is still ${socket} (it read ${seen})`),
		claim(
			code === "0" && Arr.isReadonlyArrayEmpty(listed.work),
			`/${tag}: ow ls exited 0 with no live work (exit ${code}, work ${refs(listed.work)})`,
		),
	];
});

const sessionSwitches = Effect.fn("sessionSwitches")(function* (run: Run, out: string) {
	const socket = yield* readTrimmed(`${out}/sock.txt`);
	const firstFile = yield* run.waitFor("the root's session file", "10 seconds", ({ root }) => Option.some(root.file));

	const fresh = yield* listedAfter(
		run,
		{ out, socket },
		{ tag: "new", switched: run.root.newSession, landsInFirst: false },
	);

	const back = yield* listedAfter(
		run,
		{ out, socket },
		{ tag: "resume", switched: run.root.switchSession(firstFile), landsInFirst: true },
	);

	return [...fresh, ...back];
});

const alive = (run: Run, pid: string) =>
	Effect.map(sh(run, `kill -0 ${pid} 2>/dev/null && echo alive || echo gone`), (state) => state === "alive");

const carrying = String.raw`for p in /proc/[0-9]*; do
grep -qzx "PI_OWNED_WORK_SOCK=$1" "$p/environ" 2>/dev/null && echo "${"$"}{p#/proc/} $(tr '\0' ' ' <"$p/cmdline")"
done; true`;

const processesWith = (run: Run, socket: string) =>
	Effect.map(run.exec(["sh", "-c", carrying, "sh", socket]), ({ output }) => linesOf(output));

const unitsUnder = (run: Run, prefix: string) => Effect.map(unitsOf(run), Arr.filter(Str.startsWith(prefix)));

const rootUnitOf = (cgroup: string) =>
	Str.match(/pi-ow-[0-9a-f]+(?=[.-])/u)(cgroup).pipe(
		Option.map(([unit]) => unit),
		Option.getOrElse(() => "no pi-ow unit"),
	);

const exists = (file: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(file));

const keeperServing = Effect.fn("keeperServing")(function* (run: Run, out: string) {
	const keeper = yield* run.spawn({ name: "keeper", providers: {} });

	yield* keeper.prompt(startServe(out), "5 minutes");

	const served = yield* readJson(Handle, `${out}/keeper.json`);
	const pid = yield* readTrimmed(`${out}/keeper.pid`);
	const socket = yield* readTrimmed(`${out}/keeper-sock.txt`);
	const cgroup = yield* sh(run, `cat /proc/${pid}/cgroup`);
	const root = rootUnitOf(cgroup);
	const running = yield* alive(run, pid);
	const units = yield* unitsUnder(run, root);
	const socketThere = yield* exists(socket);
	const agy = yield* processesWith(run, socket);

	return { kind: served.kind, pid, socket, cgroup, root, alive: running, units, socketThere, agy };
});

const shutdownCleans = Effect.fn("shutdownCleans")(function* (run: Run, out: string) {
	const during = yield* Effect.scoped(keeperServing(run, out));

	const look = Effect.all({
		units: unitsUnder(run, during.root),
		socketThere: exists(during.socket),
		alive: alive(run, during.pid),
		agy: processesWith(run, during.socket),
	});

	const done = (left: Effect.Success<typeof look>) =>
		Arr.isReadonlyArrayEmpty(left.units) && !left.socketThere && !left.alive && Arr.isReadonlyArrayEmpty(left.agy);

	const after = yield* polled(look, done, "60 seconds");

	yield* run.say({ whileServing: during, afterShutdown: after });

	return [
		claim(
			during.kind === "serve" &&
				during.alive &&
				Arr.isReadonlyArrayNonEmpty(during.units) &&
				during.socketThere &&
				Arr.isReadonlyArrayNonEmpty(during.agy),
			`while keeper served, its process ${during.pid} ran in ${during.root}'s units (${Arr.join(during.units, ", ")}), its socket ${during.socket} existed, and its agy ran (${Arr.join(during.agy, "; ")})`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(after.units),
			`no ${during.root} unit is left after keeper's pi ended (${Arr.join(after.units, ", ")})`,
		),
		claim(!after.socketThere, `keeper's control socket ${during.socket} is gone`),
		claim(!after.alive, `the serve's process ${during.pid} is gone`),
		claim(Arr.isReadonlyArrayEmpty(after.agy), `no agy process of keeper is left (${Arr.join(after.agy, "; ")})`),
	];
});

const play = Effect.fn("play")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const project = yield* sh(run, "pwd -P");
	const out = `${project}/ow-out`;

	yield* fs.makeDirectory(out, { recursive: true });
	yield* installShim(run);
	yield* run.exec(["git", "init", "-q"]);

	const claims: ReadonlyArray<Claim> = [
		...(yield* idleWake(run, out)),
		...(yield* midTurn(run, { out, project })),
		...(yield* delegated(run, out)),
		...(yield* sessionSwitches(run, out)),
		...(yield* shutdownCleans(run, out)),
	];

	const spawns = yield* spawnsOf(run);

	yield* run.say({ spawns: Arr.map(spawns, ({ pid, args }) => `${pid} ${args}`) });
	yield* Effect.forEach(claims, ({ ok, said }) => run.say(`${ok ? "holds" : "FAILS"} ${said}`));
	yield* Effect.forEach(claims, ({ ok, said }) => run.check(ok, said));
});

scenario({ env: process.env, model: "antigravity/gemini-4-neon", play });
