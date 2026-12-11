import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import { fakeTransport } from "#devtools/testing/index.ts";
import { exaLayer } from "./exa/index.ts";
import { type Hits, Limit, type SearchRequest, Web, webLayerWith } from "./index.ts";
import { inTurn } from "./transport.fixture.ts";
import { type Row, checkRow, recordedCharges, recordingCharges, webFor } from "./web.fixture.ts";

const hitsView = ({ provider, costUsd, hits }: Hits) =>
	Arr.join(
		[
			`provider ${provider}`,
			`cost ${costUsd.pipe(
				Option.map(String),
				Option.getOrElse(() => "-"),
			)}`,
			...Arr.map(hits, ({ title, url, published, highlights }) =>
				Arr.join(
					[
						`- ${title} <${url}> ${Option.getOrElse(published, () => "-")}`,
						...Arr.map(highlights, (line) => `  > ${line}`),
					],
					"\n",
				),
			),
		],
		"\n",
	);

const bunServe: SearchRequest = {
	query: "bun serve",
	limit: Limit.make(5),
	domains: ["bun.sh", "github.com"],
	since: Option.some("2026-01-01"),
};

const search = Effect.flatMap(Web, (web) => web.search(bunServe)).pipe(
	Effect.match({ onFailure: ({ kind, message }) => `${kind}: ${message}`, onSuccess: hitsView }),
);

const exaCosting = (costDollars?: { readonly total: number }) => () =>
	Response.json({
		results: [
			{
				title: "Bun.serve",
				url: "https://bun.sh/docs/api/http",
				publishedDate: "2026-03-01T12:00:00.000Z",
				highlights: ["one", "two", "three"],
			},
		],
		costDollars,
	});

const exaHits = exaCosting({ total: 0.007 });

const jsonText = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const parallelResults = [
	{
		url: "https://bun.sh/docs/api/http",
		title: "HTTP server",
		publish_date: "2026-03-01",
		excerpts: [Str.repeat(400)("x")],
	},
	{ url: "https://old.example/", title: "Old", publish_date: "2020-01-01", excerpts: [] },
	{ url: "https://docs.github.com/en/x", title: "Docs", publish_date: "2026-02-01", excerpts: [] },
	{ url: "https://elsewhere.example/", title: "Elsewhere", publish_date: "2026-04-01", excerpts: [] },
	{ url: "https://bun.sh/undated", title: "Undated", excerpts: [] },
];

const parallelReply = Effect.gen(function* () {
	const text = yield* jsonText({ search_id: "s", results: parallelResults });

	return yield* jsonText({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } });
});

const parallelEvent = Effect.map(parallelReply, (data) => `event: message\ndata: ${data}\n\n`);

const streamOf = (body: Effect.Effect<string, Schema.SchemaError>): ReadableStream<Uint8Array> =>
	body.pipe(Effect.orDie, Stream.fromEffect, Stream.encodeText, Stream.toReadableStream());

const parallelBody = () => streamOf(parallelEvent);

const parallelJson = () => new Response(streamOf(parallelReply), { headers: { "content-type": "application/json" } });

const parallelHits = (body: string) =>
	Str.includes("bun serve site:bun.sh OR site:github.com")(body)
		? new Response(parallelBody(), {
				headers: { "content-type": "text/event-stream" },
			})
		: new Response("", { status: 400 });

const unauthorized = () => new Response("", { status: 401 });

const busy = () => new Response("", { status: 429 });

const rows: ReadonlyArray<Row> = [
	{
		name: "with a key, Exa answers with its cost and at most two highlights a result, and gets the domains and date",
		withExaKey: true,
		routes: {
			"POST https://api.exa.ai/search": (body) =>
				Str.includes('"includeDomains":["bun.sh","github.com"],"startPublishedDate":"2026-01-01"')(body)
					? exaHits()
					: new Response("", { status: 400 }),
		},
		expect: ["provider exa\ncost 0.007\n- Bun.serve <https://bun.sh/docs/api/http> 2026-03-01\n  > one\n  > two"],
		absent: ["three"],
	},
	{
		name: "without a key, Parallel answers, with domains as site: terms, domains and date applied here, and excerpts cut",
		withExaKey: false,
		routes: { "POST https://mcp.parallel.ai/mcp": parallelHits },
		expect: [
			"provider parallel\ncost -",
			`- HTTP server <https://bun.sh/docs/api/http> 2026-03-01\n  > ${Str.repeat(300)("x")}\n`,
			"- Docs <https://docs.github.com/en/x> 2026-02-01",
		],
		absent: ["Old", "Elsewhere", "Undated", Str.repeat(301)("x")],
	},
	{
		name: "Parallel's reply as plain JSON, without an event stream, is read too",
		withExaKey: false,
		routes: { "POST https://mcp.parallel.ai/mcp": parallelJson },
		expect: ["provider parallel\ncost -\n- HTTP server <https://bun.sh/docs/api/http>"],
	},
	{
		name: "when Exa refuses the key, Parallel answers",
		withExaKey: true,
		routes: { "POST https://api.exa.ai/search": unauthorized, "POST https://mcp.parallel.ai/mcp": parallelHits },
		expect: ["provider parallel"],
	},
	{
		name: "Parallel is asked once more after it answers 429",
		withExaKey: false,
		routes: { "POST https://mcp.parallel.ai/mcp": inTurn([busy, parallelHits]) },
		expect: ["provider parallel\ncost -\n- HTTP server"],
	},
	{
		name: "when both fail, the error names each reason",
		withExaKey: true,
		routes: { "POST https://api.exa.ai/search": unauthorized, "POST https://mcp.parallel.ai/mcp": unauthorized },
		expect: ["provider: exa: ", "; parallel: https://mcp.parallel.ai/mcp answered HTTP 401"],
	},
];

test.each(rows)(
	"$name",
	checkRow(() => search),
);

test("EXA_BASE_URL can point Exa at a loopback address, since the operator set it", () => {
	const transport = fakeTransport({ "POST http://127.0.0.1:8411/search": exaHits });
	const env = ConfigProvider.fromUnknown({ EXA_API_KEY: "test-key", EXA_BASE_URL: "http://127.0.0.1:8411" });

	const web = webLayerWith({ transport, exa: exaLayer }).pipe(
		Layer.provide([ConfigProvider.layer(env), recordingCharges]),
	);

	return Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* search;

			expect(got).toStartWith("provider exa\ncost 0.007\n- Bun.serve");
		}).pipe(Effect.provide(web)),
	);
});

const chargeRows = [
	{
		name: "an Exa search that cost money records that charge once, and still shows its cost",
		exa: exaCosting({ total: 0.005 }),
		expect: "provider exa\ncost 0.005\n- Bun.serve",
		charges: [{ endpoint: "search", usd: 0.005 }],
	},
	{
		name: "an Exa search without a cost records no charge and still answers",
		exa: exaCosting(),
		expect: "provider exa\ncost -\n- Bun.serve",
		charges: [],
	},
	{
		name: "an Exa search that cost nothing records no charge and still answers",
		exa: exaCosting({ total: 0 }),
		expect: "provider exa\ncost 0\n- Bun.serve",
		charges: [],
	},
	{
		name: "a search Parallel answers after Exa fails records no charge",
		exa: unauthorized,
		expect: "provider parallel\ncost -\n- HTTP server",
		charges: [],
	},
] as const;

test.each(chargeRows)("$name", (row) => {
	const routes = { "POST https://api.exa.ai/search": row.exa, "POST https://mcp.parallel.ai/mcp": parallelHits };
	const web = webFor({ withExaKey: true, routes });

	return Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* search;
			const charges = yield* recordedCharges;

			expect({ got: Str.slice(0, row.expect.length)(got), charges }).toEqual({
				got: row.expect,
				charges: row.charges,
			});
		}).pipe(Effect.provide(web)),
	);
});

const never = () => new Response(new ReadableStream());

const slowRows = [
	{
		name: "an Exa search that never answers gives way to Parallel after 15 s",
		parallel: parallelHits,
		after: "15 seconds",
		expect: "provider parallel",
	},
	{
		name: "a search no provider answers gives up after 30 s",
		parallel: never,
		after: "30 seconds",
		expect: "provider: no search answer in 30 s",
	},
] as const;

test.each(slowRows)("$name", (row) => {
	const routes = { "POST https://api.exa.ai/search": never, "POST https://mcp.parallel.ai/mcp": row.parallel };
	const layer = Layer.provideMerge(webFor({ withExaKey: true, routes }), TestClock.layer());

	return Effect.runPromise(
		Effect.gen(function* () {
			const searching = yield* Effect.forkChild(search);

			yield* TestClock.adjust(row.after);

			const got = yield* Fiber.join(searching);

			expect(got).toStartWith(row.expect);
		}).pipe(Effect.provide(layer)),
	);
});
