import type { BeforeProviderRequestEvent, ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { ControlReply, ControlRequest, request } from "#src/client/control-socket/index.ts";
import type { FastRoot, PiHost } from "#src/client/pi/index.ts";
import { FastMode, applyFast, currentFastMode } from "./policy/index.ts";

const off: FastMode = { kind: "off" };

export type FastAccess = Effect.Effect<{ readonly root: FastRoot; readonly mode: FastMode } | undefined>;

const lookup = ({ path, id }: FastRoot) =>
	Effect.gen(function* () {
		const line = yield* Schema.encodeEffect(ControlRequest)({ tool: "check_fast", params: id, cwd: "" });
		const answer = yield* request({ path, line });
		const { isError, details } = yield* Schema.decodeEffect(ControlReply)(answer);

		return isError ? off : yield* Schema.decodeUnknownEffect(FastMode)(details);
	}).pipe(
		Effect.timeout("1 second"),
		Effect.orElseSucceed(() => off),
	);

type Model = Pick<NonNullable<ExtensionContext["model"]>, "provider" | "id" | "api">;

const eligible = ({ provider, api, id }: Model) =>
	Str.startsWith("gpt-")(id) &&
	((provider === "openai-codex" && api === "openai-codex-responses") ||
		(provider === "openai" && (api === "openai-responses" || api === "openai-completions")));

type Ui = Pick<ExtensionContext["ui"], "notify" | "setStatus">;

interface Setup {
	readonly host: Pick<PiHost<never, never>, "run" | "fork">;
	readonly rootSocket: string | undefined;
}

export const fastSession = ({ host, rootSocket }: Setup) => {
	let root = Option.none<FastRoot>();
	let mode: FastMode = off;
	let cancelTimer: Effect.Effect<void> = Effect.void;

	const active = Effect.gen(function* () {
		const source = root;
		const current = rootSocket === undefined && Option.isSome(source) ? yield* lookup(source.value) : mode;
		const now = yield* Clock.currentTimeMillis;

		return source === root ? currentFastMode({ mode: current, now }) : off;
	});

	const access: FastAccess = Effect.map(active, (current) =>
		Option.isSome(root) ? { root: root.value, mode: current } : undefined,
	);

	const check = (id: string) =>
		Effect.suspend(() =>
			rootSocket !== undefined && Option.exists(root, (source) => source.id === id) ? active : Effect.succeed(off),
		);

	const stopTimer = Effect.suspend(() => {
		const cancel = cancelTimer;
		cancelTimer = Effect.void;

		return cancel;
	});

	const reset = Effect.suspend(() => {
		root = Option.none();
		mode = off;

		return stopTimer;
	});

	const command = (args: string, { ui }: { readonly ui: Ui }) =>
		host.run(
			Effect.gen(function* () {
				if (rootSocket === undefined) {
					return;
				}

				const now = yield* Clock.currentTimeMillis;
				const reply = applyFast({ mode, args, now });

				ui.notify(reply.message, reply.kind === "error" ? "error" : "info");

				if (reply.kind === "error" || reply.mode === mode) {
					return;
				}

				const next = reply.mode;
				mode = next;
				yield* stopTimer;

				if (next.kind === "off") {
					ui.setStatus("fast", undefined);

					return;
				}

				if (next.kind === "session") {
					ui.setStatus("fast", "GPT fast · session");

					return;
				}

				const { deadline } = next;

				const end = DateTime.makeUnsafe(deadline).pipe(
					DateTime.setZone(DateTime.zoneMakeLocal()),
					DateTime.formatIsoOffset,
				);

				ui.setStatus("fast", `GPT fast until ${Str.slice(11, 19)(end)}`);

				const timer = host.fork(
					Effect.gen(function* () {
						yield* Effect.sleep(deadline - now);

						if (mode === next) {
							mode = off;
							ui.setStatus("fast", undefined);
						}
					}),
				);

				cancelTimer = Fiber.interrupt(timer);
			}),
		);

	const beforeRequest = (
		{ payload }: BeforeProviderRequestEvent,
		{ model }: { readonly model: Model | undefined },
	) => {
		if (model === undefined || !eligible(model) || !Predicate.isObject(payload) || payload["model"] !== model.id) {
			return payload;
		}

		return host.run(
			Effect.map(active, (current) => (current.kind === "off" ? payload : { ...payload, service_tier: "priority" })),
		);
	};

	return {
		access,
		check,
		reset,
		command,
		beforeRequest,
		start: (id: string, inherited?: FastRoot) => {
			root = rootSocket === undefined ? Option.fromUndefinedOr(inherited) : Option.some({ path: rootSocket, id });
		},
	};
};
