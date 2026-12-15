import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";

import { fakeFetch } from "#devtools/testing/index.ts";
import { type AccountId, accounts } from "#src/features/claude-accounts/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { askAstra, askClaude, astraIdentity } from "./pi.ts";

type Reply = (signal: AbortSignal) => Promise<Response>;

interface Asked {
	readonly account: AccountId;
	readonly body: string;
	readonly signal: AbortSignal;
}

const tokenOf = (account: AccountId) => `sk-ant-oat01-${account}`;

const oauth = (access: string) => ({
	type: "oauth",
	access,
	refresh: "refresh",
	expires: Number.MAX_SAFE_INTEGER,
});

const claims = btoa('{"https://api.openai.com/auth":{"chatgpt_account_id":"test"}}');

const credentials = {
	"openai-codex": oauth(`fake.${claims}.jwt`),
	"ultra-a": oauth(tokenOf("ultra-a")),
	"ultra-b": { type: "api_key", key: tokenOf("ultra-b") },
	ent: oauth(tokenOf("ent")),
};

const sse = (text: string) =>
	Arr.join(
		[
			'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_mock","type":"message","role":"assistant","model":"claude-opus-5-5","content":[],"usage":{"input_tokens":1,"output_tokens":0}}}',
			'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
			`event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"${text}"}}`,
			'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}',
			'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}',
			'event: message_stop\ndata: {"type":"message_stop"}',
			"",
		],
		"\n\n",
	);

const answered =
	(text: string): Reply =>
	() =>
		Promise.resolve(new Response(sse(text), { headers: { "content-type": "text/event-stream" } }));

const rateLimited =
	(headers: Readonly<Record<string, string>>): Reply =>
	() =>
		Promise.resolve(
			Response.json(
				{ type: "error", error: { type: "rate_limit_error", message: "limit" } },
				{ status: 429, headers },
			),
		);

const resetAt = (seconds: number) =>
	rateLimited({
		"anthropic-ratelimit-unified-status": "rejected",
		"anthropic-ratelimit-unified-reset": String(seconds),
	});

const badRequest: Reply = () =>
	Promise.resolve(
		Response.json(
			{ type: "error", error: { type: "invalid_request_error", message: "prompt is too long" } },
			{ status: 400 },
		),
	);

const hung: Reply = (signal) => Effect.runPromise(Effect.never, { signal });

const served = (replies: Readonly<Record<AccountId, ReadonlyArray<Reply>>>) => {
	const asked: Array<Asked> = [];

	const fetch = Object.assign(
		(...[, init]: Parameters<typeof globalThis.fetch>) => {
			const signal = init?.signal ?? new AbortController().signal;
			const body = init?.body;
			const bearer = new Headers(init?.headers).get("authorization");
			const account = Arr.findFirst(accounts, ({ id }) => bearer === `Bearer ${tokenOf(id)}`);

			if (Option.isNone(account)) {
				return badRequest(signal);
			}

			const { id } = account.value;
			const tried = Arr.filter(asked, (one) => one.account === id).length;
			const reply = Arr.get(replies[id], tried).pipe(Option.orElse(() => Arr.last(replies[id])));

			asked.push({ account: id, body: Predicate.isString(body) ? body : "", signal });

			return Effect.runPromise(Effect.yieldNow).then(() => Option.getOrElse(reply, () => badRequest)(signal));
		},
		{ preconnect: globalThis.fetch.preconnect },
	);

	return { fetch, asked: () => Arr.copy(asked) };
};

const testAuth = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const folder = yield* fs.makeTempDirectoryScoped();
	const authPath = `${folder}/auth.json`;

	const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(credentials);

	yield* fs.writeFileString(authPath, json);

	return authPath;
});

const askWith = (fetch: typeof globalThis.fetch) =>
	Effect.flatMap(testAuth, (authPath) => askClaude({ authPath, fetch }));

const inTest = <Value, Failure>(
	effect: Effect.Effect<Value, Failure, FileSystem.FileSystem | Scope.Scope>,
	world: Layer.Layer<FileSystem.FileSystem> = NodeServices.layer,
) => effect.pipe(Effect.scoped, Effect.provide(world), Effect.runPromise);

const call = { systemPrompt: "Rules of the house.", question: "Which line? Answer with one letter only.", trial: 0 };

const accountsOf = (asked: ReadonlyArray<Asked>) => Arr.map(asked, ({ account }) => account);

test("Astra asks Codex at high effort with the case prompt and returns only answer text", () =>
	inTest(
		Effect.gen(function* () {
			const events = Arr.join(
				[
					'data: {"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"reasoning","summary":[{"text":"Considering A"}]}}',
					'data: {"type":"response.output_item.done","output_index":1,"item":{"type":"message","id":"msg","role":"assistant","content":[{"type":"output_text","text":"B"}]}}',
					'data: {"type":"response.completed","response":{"status":"completed"}}',
					"",
				],
				"\n\n",
			);

			const { fetch, requests } = fakeFetch(
				() => new Response(events, { headers: { "content-type": "text/event-stream" } }),
			);

			const ask = yield* askAstra({ authPath: yield* testAuth, fetch });
			const reply = yield* ask(call);
			const [url, init] = requests[0] ?? [];
			const body = init?.body;

			const json = Predicate.isUint8Array(body)
				? (yield* Effect.promise(() => Bun.zstdDecompress(body))).toString()
				: body;

			expect(reply).toBe("B");
			expect(url).toBe("https://chatgpt.com/backend-api/codex/responses");
			expect(json).toContain('"model":"gpt-6.3-astra"');
			expect(json).toContain('"effort":"high"');
			expect(json).toContain(call.systemPrompt);
			expect(json).toContain(call.question);
			expect(astraIdentity).toContain("openai-codex/gpt-6.3-astra, reasoning high");
		}),
	));

test("a Codex rejection fails the Astra call without trying another model", () =>
	inTest(
		Effect.gen(function* () {
			const { fetch, requests } = fakeFetch(() =>
				Response.json({ error: { message: "model unavailable" } }, { status: 400 }),
			);

			const ask = yield* askAstra({ authPath: yield* testAuth, fetch });
			const failure = yield* Effect.flip(ask(call));

			expect(failure.message).toContain("model unavailable");
			expect(requests.length).toBe(1);
		}),
	));

test("a reply streamed from the mechanical alias's account returns its text, asked with the prompt at low effort", () =>
	inTest(
		Effect.gen(function* () {
			const mock = served({ "ultra-a": [answered("B")], "ultra-b": [], ent: [] });
			const ask = yield* askWith(mock.fetch);

			const reply = yield* ask(call);
			const [sent] = mock.asked();

			expect(reply).toBe("B");
			expect(accountsOf(mock.asked())).toEqual(["ultra-a"]);
			expect(sent?.body).toContain("Rules of the house.");
			expect(sent?.body).toContain('"max_tokens":1024');
			expect(sent?.body).toContain('"effort":"low"');
		}),
	));

test("a 429 moves the call to the next account, and a later call skips the limited account", () =>
	inTest(
		Effect.gen(function* () {
			const mock = served({
				"ultra-a": [rateLimited({ "retry-after": "3600" })],
				"ultra-b": [answered("C")],
				ent: [],
			});

			const ask = yield* askWith(mock.fetch);

			const first = yield* ask(call);
			const second = yield* ask(call);

			expect([first, second]).toEqual(["C", "C"]);
			expect(accountsOf(mock.asked())).toEqual(["ultra-a", "ultra-b", "ultra-b"]);
		}),
	));

test("when every account is limited, the call waits for the soonest one back and asks it", () =>
	inTest(
		Effect.gen(function* () {
			const mock = served({
				"ultra-a": [resetAt(0.9)],
				"ultra-b": [resetAt(0.2), answered("A")],
				ent: [resetAt(0.6)],
			});

			const ask = yield* askWith(mock.fetch);
			const asking = yield* Effect.forkChild(ask(call));

			yield* Effect.sync(() => mock.asked().length >= 3).pipe(eventually("5 seconds"), TestClock.withLive);

			expect(accountsOf(mock.asked())).toEqual(["ultra-a", "ultra-b", "ent"]);

			yield* TestClock.adjust("200 millis");

			const reply = yield* Fiber.join(asking).pipe(Effect.timeout("5 seconds"), TestClock.withLive);

			expect(reply).toBe("A");
			expect(accountsOf(mock.asked())).toEqual(["ultra-a", "ultra-b", "ent", "ultra-b"]);
		}),
		Layer.merge(NodeServices.layer, TestClock.layer()),
	));

test("a 429 whose reset has already passed still limits its account for a minute", () =>
	inTest(
		Effect.gen(function* () {
			const mock = served({
				"ultra-a": [
					rateLimited({
						"anthropic-ratelimit-unified-status": "rejected",
						"anthropic-ratelimit-unified-reset": "1",
					}),
				],
				"ultra-b": [answered("C")],
				ent: [],
			});

			const ask = yield* askWith(mock.fetch);
			const first = yield* ask(call);
			const second = yield* ask(call);

			expect([first, second]).toEqual(["C", "C"]);
			expect(accountsOf(mock.asked())).toEqual(["ultra-a", "ultra-b", "ultra-b"]);
		}),
	));

test("an error other than a 429 fails the call with the API's message", () =>
	inTest(
		Effect.gen(function* () {
			const mock = served({ "ultra-a": [badRequest], "ultra-b": [answered("B")], ent: [] });
			const ask = yield* askWith(mock.fetch);

			const failure = yield* Effect.flip(ask(call));

			expect(failure.message).toContain("prompt is too long");
			expect(accountsOf(mock.asked())).toEqual(["ultra-a"]);
		}),
	));

test("interrupting a call aborts its HTTP request", () =>
	inTest(
		Effect.gen(function* () {
			const mock = served({ "ultra-a": [hung], "ultra-b": [], ent: [] });
			const ask = yield* askWith(mock.fetch);

			const fiber = yield* Effect.forkChild(ask(call));

			yield* eventually(
				Effect.sync(() => mock.asked().length === 1),
				"5 seconds",
			);
			yield* Fiber.interrupt(fiber);

			expect(Arr.map(mock.asked(), ({ signal }) => signal.aborted)).toEqual([true]);
		}),
	));
