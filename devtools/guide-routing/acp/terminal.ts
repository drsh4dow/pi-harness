import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

import { startCore } from "#devtools/driver/index.ts";
import type { Trial } from "#devtools/guide-routing/contract.ts";
import { UsageError } from "#devtools/harness/index.ts";
import { exchange } from "#src/client/line-socket/index.ts";
import { Hc, hcLayer, terminalNameOf } from "#src/client/terminals/index.ts";
import { ContextLabel, labelKey } from "#src/features/loaded/index.ts";

const subscribed = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ result: Schema.JsonObject })));

const Params = Schema.Struct({
	terminal: Schema.optionalKey(Schema.String),
	type: Schema.String,
	data: Schema.optionalKey(Schema.JsonObject),
});

const Event = Schema.Union([
	Schema.Struct({ method: Schema.Literal("heartbeat") }),
	Schema.Struct({
		method: Schema.Literal("event"),
		params: Params,
	}),
]);

const event = Schema.decodeEffect(Schema.fromJsonString(Event));
const labels = Schema.decodeUnknownEffect(Schema.Record(Schema.String, Schema.String));
const context = Schema.decodeEffect(Schema.fromJsonString(ContextLabel));
const done = "parcel.done";

const subscribe = Effect.fn("subscribe")(function* (path: string, terminal: string) {
	const [ack, events] = yield* exchange({
		path,
		line: '{"id":1,"method":"events.subscribe","params":{"labels":{}}}',
	}).pipe(Stream.peel(Sink.head<string>()));

	const first = yield* Effect.fromOption(ack, () => UsageError.make({ message: "no private hc subscription" }));

	yield* subscribed(first);

	const history = yield* events.pipe(
		Stream.mapEffect((line) => event(line)),
		Stream.flatMap((entry) =>
			entry.method === "event" && entry.params.terminal === terminal && entry.params.type === "labels"
				? Stream.make(entry.params.data?.["labels"])
				: Stream.empty,
		),
		Stream.mapEffect((entry) => labels(entry)),
		Stream.takeUntil((values) => values[done] === "yes"),
		Stream.take(1024),
		Stream.runCollect,
		Effect.forkScoped,
	);

	return {
		history: Effect.gen(function* () {
			const seen = yield* Fiber.join(history);

			if (!Option.exists(Arr.last(seen), (values) => values[done] === "yes")) {
				return yield* UsageError.make({ message: "incomplete private hc event stream" });
			}

			const writes = Arr.flatMap(Arr.dropRight(seen, 1), (values) => {
				const value = values[labelKey];

				return value === undefined || value === "" ? [] : [value];
			});

			return yield* Effect.forEach(writes, (value) => context(value));
		}),
	};
});

export const privateTerminal = Effect.fn("privateTerminal")(function* ({ home, env }: Trial, runtime: string) {
	const socket = `${runtime}/herdr-core/parcel.sock`;
	env["HC_SESSION"] = "parcel";
	env["HC_SOCKET"] = socket;
	env["HC_TERMINAL_SOCKET"] = socket;
	yield* startCore({ layout: { folder: home, coreLog: `${home}/core.log`, socket }, env });

	const config = ConfigProvider.fromEnvRecord(env);
	const layer = hcLayer({ agentKey: "parcel", parent: Option.none() });
	const built = yield* Layer.build(layer).pipe(Effect.provideService(ConfigProvider.ConfigProvider, config));
	const hc = Context.get(built, Hc);

	const terminal = yield* hc
		.open({ name: terminalNameOf("parcel"), argv: ["sleep", "180"], cwd: home, env: {}, labels: {} })
		.pipe(Effect.timeout("5 seconds"));

	env["HC_TERMINAL_ID"] = terminal;
	const { history } = yield* subscribe(socket, terminal).pipe(Effect.timeout("5 seconds"));

	return { finish: hc.label(terminal, { [done]: "yes" }).pipe(Effect.andThen(history), Effect.timeout("5 seconds")) };
});
