import { expect, test } from "bun:test";

import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

import { CodexUsage, codexUsageLayer } from "./index.ts";

const token = `header.${Base64Url.encode('{"https://api.openai.com/auth":{"chatgpt_account_id":"test-account"}}')}.sig`;

const usage = (key: string) => Effect.flatMap(CodexUsage, (codex) => codex.usage(Redacted.make(key)));

const answering = (reply: () => Response) => {
	const transport = HttpClient.make((request) => {
		expect(request.method).toBe("GET");
		expect(request.url).toBe("https://chatgpt.com/backend-api/wham/usage");
		expect(request.headers["authorization"]).toBe(`Bearer ${token}`);
		expect(request.headers["chatgpt-account-id"]).toBe("test-account");

		return Effect.succeed(HttpClientResponse.fromWeb(request, reply()));
	});

	return codexUsageLayer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, transport)));
};

const both = answering(
	() =>
		new Response(`{"rate_limit":{
	"primary_window":{"used_percent":73,"limit_window_seconds":604800,"reset_at":1767225600},
	"secondary_window":{"used_percent":0,"limit_window_seconds":18000,"reset_at":null}
}}`),
);

test("Codex reports percent used, identifies windows by duration and reads resets in Unix seconds", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const windows = yield* usage(token);

			expect(windows).toEqual([
				{ name: "weekly", percent: 73, resetsAt: Option.some(DateTime.makeUnsafe("2026-01-01T00:00:00Z")) },
				{ name: "5-hour", percent: 0, resetsAt: Option.none() },
			]);
		}).pipe(Effect.provide(both)),
	));

const single = answering(
	() =>
		new Response(`{"rate_limit":{
	"primary_window":null,"secondary_window":{"used_percent":22,"limit_window_seconds":7200}
}}`),
);

test("a lone window keeps its actual period, without inventing a reset", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const windows = yield* usage(token);

			expect(windows).toEqual([{ name: "2h", percent: 22, resetsAt: Option.none() }]);
		}).pipe(Effect.provide(single)),
	));

test.each(['{"rate_limit":{"secondary_window":null}}', '{"rate_limit":null}', '{"plan_type":"free"}'])(
	"an account with no windows reports nothing for %s",
	(body) => {
		const layer = answering(() => new Response(body));

		return Effect.runPromise(
			Effect.gen(function* () {
				const windows = yield* usage(token);

				expect(windows).toEqual([]);
			}).pipe(Effect.provide(layer)),
		);
	},
);

const unknownPeriod = answering(
	() => new Response('{"rate_limit":{"primary_window":{"used_percent":8,"limit_window_seconds":0,"reset_at":0}}}'),
);

test("zero duration and reset do not invent a period or a reset date", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const windows = yield* usage(token);

			expect(windows).toEqual([{ name: "primary", percent: 8, resetsAt: Option.none() }]);
		}).pipe(Effect.provide(unknownPeriod)),
	));

test.each([
	{ name: "unrelated JSON", status: 200, body: '{"error":"private"}' },
	{ name: "invalid data", status: 200, body: '{"rate_limit":{"primary_window":{"used_percent":"private"}}}' },
	{ name: "HTTP refusal", status: 401, body: "private" },
])("$name fails without exposing account data", ({ body, status }) => {
	const layer = answering(() => new Response(body, { status }));

	return Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* Effect.flip(usage(token));

			expect(error._tag).toBe("CodexUsageError");
			expect(error.message).not.toContain("private");
			expect(error.message).not.toContain(token);
		}).pipe(Effect.provide(layer)),
	);
});

const unexpected = HttpClient.make(() => Effect.die("unexpected request"));

const noRequest = codexUsageLayer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, unexpected)));

test.each([
	"header.e30.sig",
	"not-a-token",
	`header.${Base64Url.encode('{"https://api.openai.com/auth":{"chatgpt_account_id":"   "}}')}.sig`,
])("an unusable login fails before a request is sent", (key) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* Effect.flip(usage(key));

			expect(error.message).toContain("/login openai-codex");
		}).pipe(Effect.provide(noRequest)),
	),
);
