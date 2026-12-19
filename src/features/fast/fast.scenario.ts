import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Str from "effect/String";

import { type Run, Turn, fakeServer, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";
import { eventually } from "#src/primitives/eventually.ts";

const root = "gpt-5.4-primary";
const worker = "gpt-5.4-worker";
const nested = "gpt-5.4-nested";
const paused = "gpt-5.4-paused";
const standard = "gpt-5.4-standard";
const optedOut = "gpt-5.4-opted-out";

const tiers: Array<{ readonly model: string; readonly tier: string }> = [];

const Request = Schema.Struct({
	model: Schema.String,
	service_tier: Schema.optionalKey(Schema.String),
	input: Schema.Array(Schema.Json),
});

const decode = Schema.decodeOption(Schema.fromJsonString(Request));
const encode = Schema.encodeOption(Schema.fromJsonString(Schema.Json));
const json = (value: Schema.Json) => Option.getOrThrow(encode(value));

const call = (name: string, args: Schema.JsonObject) => ({
	type: "function_call",
	name,
	arguments: json(args),
	call_id: `call_${String(tiers.length)}`,
	id: `fc_${String(tiers.length)}`,
});

const delegate = (name: string, model: string, args: { readonly fast?: boolean } = {}) =>
	call("delegate", { name, model, message: `Answer ${name}.`, ...args });

const done = { type: "message", role: "assistant", id: "msg_ok", content: [{ type: "output_text", text: "done" }] };

const block = (step: string) =>
	call("bash", {
		command: `touch "$HOME/${step}-ready"; until test -f "$HOME/${step}"; do sleep 0.1; done; echo ${step}-released`,
		timeout: 30,
	});

const reply = (model: string, last: string): Schema.JsonObject => {
	if (model === paused && Str.includes("Answer paused.")(last)) {
		return block("enable");
	}

	if (model === paused && Str.includes("enable-released")(last)) {
		return block("disable");
	}

	if (model === standard && Str.includes("Answer standard.")(last)) {
		return delegate("opted-out", `openai/${optedOut}`);
	}

	if (model !== root) {
		return done;
	}

	if (Str.includes("start relay")(last)) {
		return delegate("relay", "local/relay");
	}

	if (Str.includes("start standard")(last)) {
		return call("bash", {
			command: `ow delegate --name standard --model openai/${standard} --fast false --message "Answer standard."`,
		});
	}

	if (Str.includes("start paused")(last)) {
		return delegate("paused-relay", "local/relay");
	}

	if (Str.includes("require fast")(last)) {
		return delegate("unauthorized", `openai/${worker}`, { fast: true });
	}

	if (Str.includes("start worker")(last)) {
		return delegate("worker", `openai/${worker}`, { fast: true });
	}

	const ref = /resume (?:delegate-\d+)/u.exec(last)?.[0];

	return ref === undefined ? done : call("delegate", { continues: Str.slice(7)(ref), message: "Answer again." });
};

const answer = (body: string) =>
	Option.match(decode(body), {
		onNone: () => new Response("not a Responses request", { status: 400 }),
		onSome: ({ model, input, service_tier: tier }) => {
			tiers.push({ model, tier: tier ?? "absent" });
			const last = Option.getOrElse(Arr.last(input), () => ({}));
			const item = reply(model, json(last));

			const events = [
				{ type: "response.output_item.done", output_index: 0, item },
				{ type: "response.completed", response: { status: "completed", output: [item] } },
			];

			return new Response(
				Arr.join(
					Arr.map(events, (event) => `data: ${json(event)}\n\n`),
					"",
				),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
	});

const server = await fakeServer(answer).pipe(Effect.provideService(Scope.Scope, Scope.makeUnsafe()), Effect.runPromise);

server.unref();

const other: Array<boolean> = [];

const relay = scripted({
	reply: ({ turn, task }, body) => {
		other.push(Str.includes('"service_tier"')(body));
		const waiting = task === "Answer paused-relay.";
		const name = waiting ? "paused" : "nested";
		const model = waiting ? paused : nested;

		return turn === 0
			? Turn.Tools({
					calls: [{ name: "delegate", input: { name, model: `openai/${model}`, message: `Answer ${name}.` } }],
				})
			: Turn.Text({ text: "done" });
	},
});

const wakes = wakesWith(
	Schema.Struct({ name: Schema.String, ref: Schema.String, outcome: Schema.Struct({ status: Schema.String }) }),
);

const completed = (run: Run, name: string, ...previous: Array<string>) =>
	run.waitFor(`completion of ${name}`, "40 seconds", ({ root: primary }) =>
		Arr.findFirst(
			wakes(primary.entries),
			({ details }) => details.name === name && !previous.includes(details.ref) && details.outcome.status === "done",
		),
	);

const seen = (target: string) =>
	Arr.join(
		Arr.map(
			Arr.filter(tiers, ({ model }) => model === target),
			({ tier }) => tier,
		),
		",",
	);

const footer = Effect.fn("footer")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const runtime = `${run.home}/open`;
	const systemRuntime = yield* Config.String("XDG_RUNTIME_DIR");

	yield* fs.makeDirectory(runtime);
	yield* fs.chmod(runtime, 0o755);
	yield* fs.symlink(`${systemRuntime}/systemd`, `${runtime}/systemd`);

	const tui = yield* run.spawnTui({ name: "fast-footer", env: { XDG_RUNTIME_DIR: runtime } });

	yield* tui.waitFor("the extensions to load", "1 minute", Str.includes("[Extensions]"));

	const enter = (command: string, expected: string) =>
		Effect.gen(function* () {
			const mark = yield* tui.mark;

			yield* tui.write(command);
			yield* tui.press("Enter");
			yield* tui.waitFor(expected, "15 seconds", (text) => Str.includes(expected)(Str.slice(mark)(text)));
		});

	yield* enter("/fast", "GPT fast · session");
	yield* enter("require fast", "BadDelegate");
	yield* run.check(
		Str.endsWith(",priority")(seen(root)),
		"an unbridged primary keeps priority but refuses fast: true",
	);
	yield* enter("/fast 2h", "GPT fast until");
	yield* enter("/fast until 25:00 UTC", "Use /fast");
	yield* enter("/fast status", "Fast mode is on until");
	yield* enter("/fast off", "Fast mode is off.");
	const path = yield* tui.capture("footer");

	yield* run.say(path);
});

scenario({
	env: process.env,
	rootEnv: { PI_OFFLINE: "1" },
	model: `openai/${root}`,
	models: {
		openai: {
			baseUrl: `http://127.0.0.1:${String(server.port)}/v1`,
			api: "openai-responses",
			apiKey: "scripted",
			models: Arr.map([root, worker, nested, paused, standard, optedOut], (id) => ({ id })),
		},
		local: { ...relay.provider("local"), api: "anthropic-messages", apiKey: "scripted", models: [{ id: "relay" }] },
	},
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* run.root.prompt("normal speed");
			yield* run.root.prompt("/fast 2h");
			yield* run.root.prompt("fast speed");
			yield* run.say(tiers);
			yield* run.check(seen(root) === "absent,priority", "only the second OpenAI request uses priority");
			yield* run.root.prompt("start worker");
			const first = yield* completed(run, "worker");
			yield* run.root.prompt("start standard");
			const slow = yield* completed(run, "standard");
			yield* run.root.prompt(`resume ${slow.details.ref}`);
			yield* completed(run, "standard", slow.details.ref);
			yield* run.root.prompt("start relay");
			yield* completed(run, "relay");
			yield* run.check(
				seen(nested) === "priority" && other.length > 0 && !Arr.some(other, Boolean),
				"the non-GPT relay passes authorization without sending a tier",
			);
			yield* run.say(tiers);
			yield* run.check(
				seen(standard) === "absent,absent,absent,absent" &&
					seen(optedOut) === "absent" &&
					seen(worker) === "priority",
				"ow opts out for the subtree and continuation while the explicit worker uses priority",
			);
			yield* run.root.prompt("/fast off");
			yield* run.root.prompt("require fast");
			yield* run.waitFor("refusal of fast: true while off", "10 seconds", ({ root: primary }) =>
				Arr.findFirst(
					primary.entries,
					(entry) =>
						entry.type === "message" &&
						entry.message.role === "toolResult" &&
						entry.message.toolName === "delegate" &&
						entry.message.isError,
				),
			);
			yield* run.root.prompt("start paused");
			yield* eventually(fs.exists(`${run.home}/enable-ready`), "30 seconds");
			yield* run.root.prompt("/fast 30m");
			yield* fs.writeFileString(`${run.home}/enable`, "");
			yield* eventually(fs.exists(`${run.home}/disable-ready`), "30 seconds");
			yield* run.root.prompt("/fast off");
			yield* fs.writeFileString(`${run.home}/disable`, "");
			yield* completed(run, "paused-relay");
			yield* run.root.prompt(`resume ${first.details.ref}`);
			const resumed = yield* completed(run, "worker", first.details.ref);
			yield* run.say(tiers);
			yield* run.check(
				seen(paused) === "absent,priority,absent" && seen(worker) === "priority,absent",
				"a nested worker follows /fast after each tool and a continuation sees off",
			);

			yield* run.root.prompt("/fast");
			yield* run.root.prompt(`resume ${resumed.details.ref}`);
			yield* completed(run, "worker", first.details.ref, resumed.details.ref);
			yield* run.check(seen(worker) === "priority,absent,priority", "the continuation follows re-enablement");
			yield* run.root.prompt("session speed");
			yield* run.root.newSession;
			yield* run.root.prompt("another session");

			yield* run.check(
				Str.endsWith(",priority,absent")(seen(root)),
				"a new session does not inherit the previous session's priority",
			);
			yield* Effect.scoped(footer(run));
		}),
});
