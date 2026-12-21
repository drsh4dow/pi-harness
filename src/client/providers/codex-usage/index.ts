import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Window } from "#src/client/providers/claude-usage/index.ts";

class CodexUsageError extends Schema.TaggedError<CodexUsageError, { readonly brand: unique symbol }>()(
	"CodexUsageError",
	{ message: Schema.String },
) {}

export class CodexUsage extends Context.Service<
	CodexUsage,
	{
		readonly usage: (token: Redacted.Redacted) => Effect.Effect<ReadonlyArray<Window>, CodexUsageError>;
	}
>()("pi-harness/client/providers/codex-usage/CodexUsage") {}

const authClaim = "https://api.openai.com/auth";

const AccountId = Schema.NonEmptyString.check(Schema.isTrimmed());

const Claims = Schema.Struct({ [authClaim]: Schema.Struct({ chatgpt_account_id: AccountId }) });

const Payload = Schema.StringFromBase64Url.pipe(Schema.decodeTo(Schema.fromJsonString(Claims)));

const decodeToken = Schema.decodeUnknownEffect(Schema.Tuple([Schema.NonEmptyString, Payload, Schema.NonEmptyString]));

const WindowWire = Schema.Struct({
	used_percent: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
	limit_window_seconds: Schema.Int,
	reset_at: Schema.OptionFromOptionalNullOr(Schema.Int),
});

const Limits = Schema.Struct({
	primary_window: Schema.OptionFromOptionalNullOr(WindowWire),
	secondary_window: Schema.OptionFromOptionalNullOr(WindowWire),
}).pipe(Schema.NullOr);

const UsageWire = Schema.Union([
	Schema.Struct({ rate_limit: Limits }),
	Schema.Struct({ plan_type: Schema.String, rate_limit: Schema.optionalKey(Limits) }),
]);

const decodeUsage = Schema.decodeEffect(Schema.fromJsonString(UsageWire));

const names = new Map([
	[18_000, "5-hour"],
	[604_800, "weekly"],
]);

const windowOf = (slot: string, wire: Option.Option<typeof WindowWire.Type>) =>
	Option.map(wire, ({ limit_window_seconds: seconds, used_percent, reset_at }): Window => ({
		name: seconds > 0 ? (names.get(seconds) ?? Duration.format(Duration.seconds(seconds))) : slot,
		percent: used_percent,
		resetsAt: reset_at.pipe(
			Option.filter((at) => at > 0),
			Option.flatMap((at) => DateTime.make(at * 1000)),
		),
	}));

const windowsOf = ({ rate_limit: limits }: typeof UsageWire.Type): ReadonlyArray<Window> =>
	limits === null || limits === undefined
		? []
		: Arr.getSomes([windowOf("primary", limits.primary_window), windowOf("secondary", limits.secondary_window)]);

const make = Effect.map(HttpClient.HttpClient, (http) => {
	const client = http.pipe(
		HttpClient.filterStatusOk,
		HttpClient.retryTransient({
			retryOn: "errors-and-responses",
			times: 2,
			schedule: Schedule.exponential("500 millis"),
		}),
	);

	return CodexUsage.of({
		usage: Effect.fnUntraced(function* (token) {
			const [, claims] = yield* token.pipe(
				Redacted.value,
				Str.split("."),
				decodeToken,
				Effect.mapError(() => CodexUsageError.make({ message: "Invalid Codex login. Run /login openai-codex." })),
			);

			const body = yield* HttpClientRequest.get("https://chatgpt.com/backend-api/wham/usage").pipe(
				HttpClientRequest.bearerToken(token),
				HttpClientRequest.setHeader("ChatGPT-Account-Id", claims[authClaim].chatgpt_account_id),
				client.execute,
				Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
				Effect.flatMap((response) => response.text),
				Effect.mapError(({ reason }) =>
					CodexUsageError.make({
						message: Predicate.isTagged(reason, "StatusCodeError")
							? `Codex usage answered HTTP ${reason.response.status}.`
							: "Could not read Codex usage.",
					}),
				),
			);

			const usage = yield* decodeUsage(body).pipe(
				Effect.mapError(() => CodexUsageError.make({ message: "Invalid Codex usage response." })),
			);

			return windowsOf(usage);
		}),
	});
});

export const codexUsageLayer = Layer.effect(CodexUsage, make);

export const codexUsageFetchLayer = Layer.provide(codexUsageLayer, FetchHttpClient.layer);
