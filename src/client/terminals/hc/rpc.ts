import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { exchange } from "#src/client/line-socket/index.ts";

export class HcError extends Schema.TaggedError<HcError, { readonly brand: unique symbol }>()("HcError", {
	method: Schema.String,
	kind: Schema.String,
	message: Schema.String,
}) {}

const Kind = Schema.Struct({ kind: Schema.String });
export const Failure = Schema.Struct({ message: Schema.String, data: Schema.optionalKey(Kind) });
const Request = Schema.fromJsonString(Schema.Struct({ id: Schema.Int, method: Schema.String, params: Schema.Json }));

export const rpcError =
	(method: string) =>
	({ message, data }: typeof Failure.Type) =>
		HcError.make({ method, kind: data?.kind ?? "rpc", message });

export const transient = (error: HcError) => error.kind === "closed" || error.kind === "socket";
export const closed = (method: string) => HcError.make({ method, kind: "closed", message: "the hc socket closed" });
export const retrying = Schedule.min([Schedule.exponential("100 millis"), Schedule.spaced("5 seconds")]);
export const safely = { while: transient, times: 10, schedule: retrying };

export const lines =
	(socket: string) =>
	<Out>(method: string, params: Schema.Json, schema: Schema.Decoder<Out>) =>
		Schema.encodeEffect(Request)({ id: 1, method, params }).pipe(
			Effect.orDie,
			Effect.map((line) => exchange({ path: socket, line })),
			Stream.unwrap,
			Stream.mapError((error) => HcError.make({ method, kind: "socket", message: error.message })),
			Stream.mapEffect((line) =>
				Schema.decodeEffect(Schema.fromJsonString(schema))(line).pipe(
					Effect.mapError((error) => HcError.make({ method, kind: "decode", message: error.message })),
				),
			),
		);

export const call =
	(socket: string) =>
	<Out>(method: string, params: Schema.Json, result: Schema.Decoder<Out>) =>
		lines(socket)(method, params, Schema.Union([Schema.Struct({ result }), Schema.Struct({ error: Failure })])).pipe(
			Stream.runHead,
			Effect.flatMap(Effect.fromOption(() => closed(method))),
			Effect.flatMap((it) => ("error" in it ? Effect.fail(rpcError(method)(it.error)) : Effect.succeed(it.result))),
		);
