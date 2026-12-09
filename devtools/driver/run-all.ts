import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Runtime from "effect/Runtime";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const repo = Str.replace(/\/devtools\/driver$/u, "")(import.meta.dirname);

const isLive = Str.endsWith(".live.scenario.ts");

export const scenarios = Effect.promise(() =>
	Array.fromAsync(new Bun.Glob("src/**/*.scenario.ts").scan({ cwd: repo })),
).pipe(
	Effect.map((found) => {
		const files = Arr.sort(found, Str.Order);

		return {
			fast: Arr.filter(files, (file) => !isLive(file)),
			live: Arr.filter(files, isLive),
		};
	}),
);

const nameOf = Str.replace(/^(?:.*\/)?(?<name>[^/]+?)(?:\.live)?\.scenario\.ts$/u, "$<name>");

const verdictOf = (code: number) => {
	if (code === 0) {
		return "pass";
	}

	if (code === 1) {
		return "fail";
	}

	return code === 130 ? "interrupted" : "broken";
};

const evidenceOf = (output: string) =>
	Arr.findLast(Str.split(output, "\n"), Str.startsWith("evidence ")).pipe(
		Option.map(Str.replace(/^evidence /u, "")),
		Option.getOrElse(() => "no evidence folder"),
	);

const played = Effect.fn("played")(function* (file: string, logs: string) {
	const fs = yield* FileSystem.FileSystem;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const name = nameOf(file);
	const log = `${logs}/${name}.log`;
	const started = yield* Clock.currentTimeMillis;
	const handle = yield* spawner.spawn(ChildProcess.make("bun", [file], { cwd: repo, stdin: "ignore" }));

	const [code] = yield* Effect.all([handle.exitCode, Stream.run(handle.all, fs.sink(log))], { concurrency: 2 }).pipe(
		Effect.onInterrupt(() => Console.log(`interrupted ${name}\n  log ${log}`)),
	);

	const finished = yield* Clock.currentTimeMillis;
	const output = yield* fs.readFileString(log);
	const seconds = Math.round((finished - started) / 1000);
	const verdict = verdictOf(code);
	const line = `${verdict} ${name} in ${String(seconds)} s  ${evidenceOf(output)}`;

	yield* Console.log(verdict === "pass" ? line : `${line}\n  log ${log}`);

	return verdict === "pass";
}, Effect.scoped);

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const found = yield* scenarios;
	const args = Arr.drop(process.argv, 2);
	const live = Arr.contains(args, "--live");
	const names = Arr.filter(args, (arg) => arg !== "--live");
	const pool = live ? [...found.fast, ...found.live] : found.fast;
	const picked = (file: string) => Arr.isReadonlyArrayEmpty(names) || Arr.contains(names, nameOf(file));
	const chosen = Arr.filter(pool, picked);

	if (Arr.isReadonlyArrayEmpty(chosen)) {
		yield* Console.error(
			`no scenario named ${Arr.join(names, ", ")}${live ? "" : " among the fast ones; --live adds the live ones"}`,
		);

		return 1;
	}

	const logs = yield* fs.makeTempDirectory({ prefix: "pi-run-all-" });

	yield* Console.log(`running ${Arr.join(Arr.map(chosen, nameOf), ", ")}; logs in ${logs}`);

	const passed = yield* Effect.forEach(chosen, (file) => played(file, logs), { concurrency: "unbounded" });

	return Arr.every(passed, Predicate.isTruthy) ? 0 : 1;
});

const exitCode: Runtime.Teardown = (exit, onExit) => {
	if (Exit.isSuccess(exit)) {
		onExit(Predicate.isNumber(exit.value) ? exit.value : 1);
	} else {
		onExit(Cause.hasInterruptsOnly(exit.cause) ? 130 : 1);
	}
};

if (import.meta.main) {
	NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)), { teardown: exitCode });
}
