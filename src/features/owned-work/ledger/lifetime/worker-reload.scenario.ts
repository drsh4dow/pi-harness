import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type TuiRoot, Turn, scenario, scripted } from "#devtools/driver/index.ts";

const model = "local/driver";
const start = "Start two workers to wait for the build.";
const task = "Wait for the build to finish.";
const stop = "Cancel just the first worker.";
const pending = "Both workers started.";
const stopped = "The first worker stopped.";
const delegate = (name: string) => ({ name: "delegate", input: { name, model, message: task } });

const Cancelled = Schema.Struct({
	ref: Schema.Literal("delegate-1"),
	outcome: Schema.Struct({ status: Schema.Literal("failed"), reason: Schema.Literal("cancelled") }),
});

const CancelReply = Schema.Struct({ results: Schema.Tuple([Cancelled]) });
const cancellation = Schema.decodeUnknownOption(Schema.fromJsonString(CancelReply));
const bash = (command: string) => ({ name: "bash", input: { command } });

const script = scripted({
	reply: ({ task: assignment, last, turn }) => {
		if (assignment === task) {
			const command = turn === 0 ? 'echo "$PI_OWNED_WORK_SLICE"' : "sleep 180";

			return Turn.Tools({ calls: [bash(command)] });
		}

		if (last === start) {
			return Turn.Tools({
				calls: [delegate("test"), delegate("package"), bash('echo "$PI_OWNED_WORK_SOCK" > ~/control')],
			});
		}

		if (last === stop) {
			return Turn.Tools({ calls: [{ name: "wait", input: { timeout: 1 } }] });
		}

		if (Str.includes("delegate-1, delegate-2 still run")(last)) {
			return Turn.Tools({ calls: [{ name: "cancel", input: { of: [{ ref: "delegate-1" }] } }] });
		}

		if (turn === 1) {
			return Turn.Text({ text: pending });
		}

		return Turn.Text({ text: Option.isSome(cancellation(last)) ? stopped : "Unexpected result." });
	},
});

const entered = Effect.fn("entered")(function* (tui: TuiRoot, text: string) {
	const mark = yield* tui.mark;

	yield* tui.write(text);
	yield* tui.press("Enter");

	return (shown: string) => (output: string) => Str.includes(shown)(Str.slice(mark)(output));
});

const inputs = (assignment: string) =>
	Arr.flatMap(script.asked(), (request) => (request.task === assignment ? [Str.trim(request.last)] : []));

const workersReady = () => {
	const slices = inputs(task);
	const first = Arr.findFirst(slices, Str.endsWith("-delegate1"));

	return first.pipe(
		Option.map(Str.replace(/-delegate1$/u, "")),
		Option.filter((root) => /^pi-ow-[\da-f]+$/u.test(root) && Arr.contains(slices, `${root}-delegate2`)),
	);
};

const checkUnits = Effect.fn("checkUnits")(function* (run: Run, root: string, phase: "cancel" | "quit") {
	const list = run.exec(["systemctl", "--user", "list-units", "--all", "--plain", "--no-legend", `${root}*`]);

	const expected = (output: string) =>
		phase === "quit"
			? output === ""
			: !Str.includes(`${root}-delegate1`)(output) && Str.includes(`${root}-delegate2.scope`)(output);

	const units = yield* Effect.repeat(list, {
		until: ({ output }) => expected(output),
		schedule: Schedule.spaced("200 millis"),
		times: 50,
	});

	yield* run.say({ phase, units: units.output });
	yield* run.check(units.code === 0 && expected(units.output), `unexpected units under ${root} after ${phase}`);
});

const play = Effect.fn("play")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const tui = yield* run.spawnTui({ name: "workers" });

	yield* tui.waitFor("Pi to start", "1 minute", Str.includes("[Extensions]"));

	const started = yield* entered(tui, start);

	yield* tui.waitFor("the worker handles", "1 minute", started(pending));

	const root = yield* run.waitFor("both workers running before /reload", "1 minute", workersReady);
	const socket = yield* Effect.map(fs.readFileString(`${run.home}/control`), Str.trim);
	const open = yield* fs.exists(socket);

	yield* run.check(open, `the primary listens at ${socket}`);

	const reload = yield* entered(tui, "/reload");

	yield* tui.waitFor("the unchanged extensions to reload", "1 minute", reload("Reloaded keybindings"));

	const cancelled = yield* entered(tui, stop);

	yield* tui.waitFor("a cancellation after both workers survived reload", "1 minute", cancelled(stopped));
	yield* run.say({ socket, primary: inputs(start), workers: inputs(task) });

	const reopened = yield* fs.exists(socket);

	yield* run.check(reopened, "reload reopened the same socket");
	yield* checkUnits(run, root, "cancel");
	yield* entered(tui, "/quit");

	const code = yield* tui.exited.pipe(Effect.timeoutOption("30 seconds"));

	const left = yield* fs.exists(socket);

	yield* run.check(Option.contains(code, 0), "the primary exited cleanly with the second worker running");
	yield* run.check(!left, `shutdown removed ${socket}`);
	yield* checkUnits(run, root, "quit");
});

scenario({
	env: process.env,
	rootEnv: { PI_OFFLINE: "1" },
	model,
	models: {
		local: { ...script.provider("local"), api: "anthropic-messages", apiKey: "scripted", models: [{ id: "driver" }] },
	},
	play: (run) => Effect.scoped(play(run)),
});
