import { uuidv7 } from "@earendil-works/pi-ai";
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
import type { FastGrant, PiHost } from "#src/client/pi/index.ts";
import { type FastMode, applyFast, currentFastMode } from "./policy/index.ts";

const confirmed = ({ path, id }: FastGrant) =>
	Effect.gen(function* () {
		const line = yield* Schema.encodeEffect(ControlRequest)({ tool: "check_fast", params: id, cwd: "" });
		const answer = yield* request({ path, line });
		const { isError, details } = yield* Schema.decodeEffect(ControlReply)(answer);

		return !isError && details === true;
	}).pipe(
		Effect.timeout("1 second"),
		Effect.orElseSucceed(() => false),
	);

const off: FastMode = { kind: "off" };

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
	let grant = Option.none<FastGrant>();
	let cancelTimer: Effect.Effect<void> = Effect.void;

	const active = Effect.gen(function* () {
		const candidate = Option.getOrUndefined(grant);
		const authorized = candidate !== undefined && (rootSocket !== undefined || (yield* confirmed(candidate)));
		const now = yield* Clock.currentTimeMillis;
		const mode = currentFastMode({ mode: candidate?.mode ?? off, now });

		return authorized && candidate === Option.getOrUndefined(grant) && mode.kind !== "off" ? candidate : undefined;
	});

	const reset = Effect.suspend(() => {
		grant = Option.none();
		const cancel = cancelTimer;
		cancelTimer = Effect.void;

		return cancel;
	});

	const command = (args: string, { ui }: { readonly ui: Ui }) =>
		host.run(
			Effect.gen(function* () {
				if (rootSocket === undefined) {
					return;
				}

				const now = yield* Clock.currentTimeMillis;
				const mode = Option.getOrUndefined(grant)?.mode ?? off;
				const reply = applyFast({ mode, args, now });

				ui.notify(reply.message, reply.kind === "error" ? "error" : "info");

				if (reply.kind === "error" || reply.mode === mode) {
					return;
				}

				yield* reset;

				if (reply.mode.kind === "off") {
					ui.setStatus("fast", undefined);

					return;
				}

				const next = { path: rootSocket, id: uuidv7(), mode: reply.mode };
				grant = Option.some(next);

				if (reply.mode.kind === "session") {
					ui.setStatus("fast", "GPT fast · session");

					return;
				}

				const { deadline } = reply.mode;

				const end = DateTime.makeUnsafe(deadline).pipe(
					DateTime.setZone(DateTime.zoneMakeLocal()),
					DateTime.formatIsoOffset,
				);

				ui.setStatus("fast", `GPT fast until ${Str.slice(11, 19)(end)}`);

				const timer = host.fork(
					Effect.gen(function* () {
						yield* Effect.sleep(deadline - now);

						if (Option.getOrUndefined(grant) === next) {
							grant = Option.none();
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
			Effect.map(active, (allowed) => (allowed === undefined ? payload : { ...payload, service_tier: "priority" })),
		);
	};

	return {
		active,
		reset,
		command,
		beforeRequest,
		inherit: (inherited: FastGrant | undefined) => {
			grant = Option.fromUndefinedOr(inherited);
		},
	};
};
