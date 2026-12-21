import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { spawned } from "#devtools/testing/index.ts";

const fakePi = `
import * as Base64Url from "effect/encoding/Base64Url";
import { usage } from "${import.meta.dirname}/index.ts";

const token = "header." + Base64Url.encode('{"https://api.openai.com/auth":{"chatgpt_account_id":"test-account"}}') + ".sig";
const reply = process.env.CODEX_REPLY;
let requests = 0;
globalThis.fetch = (url, init) => {
	requests++;
	const headers = new Headers(init.headers);
	if (reply === undefined || init.method !== "GET" || init.redirect !== "error" ||
		String(url) !== "https://chatgpt.com/backend-api/wham/usage" ||
		headers.get("authorization") !== "Bearer " + token || headers.get("chatgpt-account-id") !== "test-account") {
		throw new Error("unexpected usage request");
	}
	return Promise.resolve(new Response(reply, { status: Number(process.env.CODEX_STATUS) }));
};

const seen = [];
const registered = {};
const stored = [];
const theme = { fg: (_color, text) => text, bold: (text) => text, bg: (_color, text) => text };
let live;

usage({
	appendEntry: (type, card) => {
		stored.push(card);
		seen.push({ entry: type, blocks: card.blocks });
	},
	registerCommand: (name, { handler }) => {
		registered[name] = handler;
	},
	registerEntryRenderer: (type, render) => {
		registered[type + " entry"] = render;
	},
	on: (event, handler) => {
		registered[event] = handler;
	},
});

await registered.usage("", {
	modelRegistry: {
		getApiKeyForProvider: (provider) => Promise.resolve(provider === "openai-codex" && reply !== undefined ? token : undefined),
	},
	ui: {
		setWidget: (key, widget) => {
			if (widget !== undefined) {
				live = widget({ requestRender: () => {} }, theme);
				seen.push({ widget: key, shown: true });
			} else {
				const lines = live.render(80).map((line) => line.trim());
				seen.push({ widget: key, shown: false, header: lines[1].slice(2), google: lines.some((line) => line.startsWith("google  ")) });
			}
		},
	},
});

const drawn = (data) => registered["usage entry"]({ data }, {}, theme) !== undefined;
seen.push({ entry: "usage", storedDrawn: drawn(stored[0]), malformedDrawn: drawn({ readAt: "Nov 10, 16:40", blocks: "none" }) });

await registered.session_shutdown();
if (requests !== (reply === undefined ? 0 : 1)) throw new Error("unexpected number of usage requests");
console.log(JSON.stringify(seen));
`;

const decodeSeen = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.Json)));

const runUsage = (
	files: Readonly<Record<string, string>>,
	codex?: { readonly status: number; readonly body: string },
) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const agentDir = yield* fs.makeTempDirectoryScoped();
		const emptyPath = yield* fs.makeTempDirectoryScoped();

		yield* fs.makeDirectory(`${agentDir}/sessions`);
		yield* Effect.forEach(Rec.toEntries(files), ([name, text]) => fs.writeFileString(`${agentDir}/${name}`, text));

		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", fakePi],
			env: {
				HOME: Bun.env["HOME"] ?? "",
				PI_CODING_AGENT_DIR: agentDir,
				PATH: emptyPath,
				CODEX_REPLY: codex?.body,
				CODEX_STATUS: String(codex?.status),
			},
		});

		return code === 0 ? yield* decodeSeen(stdout) : yield* Effect.die(stderr);
	});

const unreadable = (why: string) => ({ kind: "unreadable", why });

const noOtherLogins = [
	{ account: "ultra-a", via: "usage page", body: unreadable("ultra-a has no login. Run /login ultra-a.") },
	{ account: "ultra-b", via: "one-token probe", body: unreadable("ultra-b has no login. Run /login ultra-b.") },
	{ account: "ent", via: "usage page", body: unreadable("ent has no login. Run /login ent.") },
	{
		account: "opencode-go",
		via: "OpenCode Go usage API",
		body: unreadable("opencode-go has no login. Run /login opencode-go."),
	},
	{ account: "antigravity", via: "agy usage", body: unreadable("NotFound: ChildProcess.spawn (agy usage --json)") },
];

const codexSource = { account: "openai-codex", via: "Codex usage API" };

const noLogins = [
	...noOtherLogins,
	{ ...codexSource, body: unreadable("openai-codex has no login. Run /login openai-codex.") },
];

const estimate = (account: string, text: string) => ({
	account,
	via: "estimate from pi's sessions at list prices",
	body: { kind: "read", rows: [{ kind: "note", name: "last 30 days", text, quiet: false }] },
});

test("/usage shows a card that fills in, then stores the finished card as one entry, which draws only as a card, and leaves google out while it has no reply", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const seen = yield* runUsage({});

			expect(seen).toEqual([
				{ widget: "usage", shown: true },
				{
					entry: "usage",
					blocks: [
						...noLogins,
						estimate("google-ai-ultra", "$0.00 over 0 replies"),
						estimate("openai", "$0.00 over 0 replies"),
					],
				},
				{ widget: "usage", shown: false, header: "Usage  8 of 8 accounts read", google: false },
				{ entry: "usage", storedDrawn: true, malformedDrawn: false },
			]);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));

const replyLine = (provider: string, timestamp: number, usage: string) =>
	`{"type":"message","message":{"role":"assistant","provider":"${provider}","model":"gemini-4-neon","timestamp":${String(timestamp)},"usage":{${usage}}}}`;

test.each([
	{
		name: "shows a Codex gauge",
		status: 200,
		body: '{"rate_limit":{"primary_window":{"used_percent":31,"limit_window_seconds":604800}}}',
		expected: { kind: "read", rows: [{ kind: "gauge", name: "weekly", percent: 31, detail: "" }] },
	},
	{
		name: "reports no gauges when the plan has no usage windows",
		status: 200,
		body: '{"plan_type":"free","rate_limit":null}',
		expected: { kind: "read", rows: [] },
	},
	{
		name: "keeps malformed Codex usage data private",
		status: 200,
		body: '{"rate_limit":{"primary_window":"private account details"}}',
		expected: unreadable("Invalid Codex usage response."),
	},
	{
		name: "keeps a Codex refusal private",
		status: 401,
		body: "private account details",
		expected: unreadable("Codex usage answered HTTP 401."),
	},
])("/usage $name alongside the separate OpenAI spend estimate", ({ expected, ...reply }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis;
			const files = { "sessions/openai.jsonl": replyLine("openai", now - 60_000, '"cost":{"total":0.42}') };
			const seen = yield* runUsage(files, reply);

			expect(seen[1]).toEqual({
				entry: "usage",
				blocks: [
					...noOtherLogins,
					{ ...codexSource, body: expected },
					estimate("google-ai-ultra", "$0.00 over 0 replies"),
					estimate("openai", "$0.42 over 1 replies"),
				],
			});
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	),
);

test("/usage shows google once it has a reply, and google-ai-ultra's unpriced replies at google's list price", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis;
			const aMinuteAgo = now - 60_000;

			const seen = yield* runUsage({
				"sessions/one.jsonl": Arr.join(
					[
						replyLine("google", aMinuteAgo, `"cost":{"total":0.25}`),
						replyLine("google-ai-ultra", aMinuteAgo, `"input":1000000,"output":100000,"cost":{"total":0}`),
					],
					"\n",
				),
			});

			expect([seen[1], seen[2]]).toEqual([
				{
					entry: "usage",
					blocks: [
						...noLogins,
						estimate("google", "$0.25 over 1 replies"),
						estimate("google-ai-ultra", "$4.50 over 1 replies"),
						estimate("openai", "$0.00 over 0 replies"),
					],
				},
				{ widget: "usage", shown: false, header: "Usage  9 of 9 accounts read", google: true },
			]);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));

test("/usage leaves google out and shows google-ai-ultra and openai as unreadable when the usage ledger cannot be read", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const seen = yield* runUsage({ "usage-ledger": "a file where the ledger folder belongs" });

			expect([seen[1], seen[2]]).toMatchObject([
				{
					entry: "usage",
					blocks: [
						...noLogins,
						{ account: "google-ai-ultra", body: { kind: "unreadable" } },
						{ account: "openai", body: { kind: "unreadable" } },
					],
				},
				{ widget: "usage", shown: false, header: "Usage  8 of 8 accounts read", google: false },
			]);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));
