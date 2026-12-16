import type { JsonValue } from "@earendil-works/pi-ai";
import { defineTool } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { type Static, Type } from "typebox";

import { type PiHost, toolResult } from "#src/client/pi/index.ts";
import { Store } from "#src/client/web-cache/index.ts";
import { Limit, PublicUrl, Web, WebError } from "#src/client/web/index.ts";
import { fetchReply, hitsJson } from "./view.ts";

const Host = Type.String({ minLength: 1 });

const SearchParams = Type.Object({
	query: Type.String({ minLength: 1, description: "Search query" }),
	limit: Type.Optional(
		Type.Integer({ minimum: 1, maximum: 10, description: "Maximum number of results (default: 5)" }),
	),
	domains: Type.Optional(Type.Array(Host, { description: 'Limit results to these hosts, e.g. ["bun.sh"]' })),
	since: Type.Optional(
		Type.String({ format: "date", description: "Earliest publication date (YYYY-MM-DD, inclusive)" }),
	),
});

const FetchParams = Type.Object({ url: Type.String({ minLength: 1, description: "HTTP or HTTPS URL to fetch" }) });

const annotations = { readOnlyHint: true, openWorldHint: true };

interface Reply {
	readonly text: string;
	readonly json: JsonValue;
}

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const asJson = (json: JsonValue) =>
	encode(json).pipe(
		Effect.orDie,
		Effect.map((text): Reply => ({ text, json })),
	);

export const searchCall = ({ query, limit, domains, since }: Static<typeof SearchParams>) =>
	Effect.flatMap(Web, (web) =>
		web.search({
			query,
			limit: Limit.make(limit ?? 5),
			domains: domains ?? [],
			since: Option.fromUndefinedOr(since),
		}),
	).pipe(Effect.flatMap((hits) => asJson(hitsJson(hits))));

const target = (url: string) =>
	Schema.decodeEffect(PublicUrl)(url).pipe(
		Effect.mapError(({ message }) => WebError.make({ kind: "blocked", message })),
	);

export const fetchCall = ({ url }: Static<typeof FetchParams>) =>
	Effect.gen(function* () {
		const web = yield* Web;
		const store = yield* Store;
		const page = yield* Effect.flatMap(target(url), web.read);
		const saved = yield* store.save(page);

		return fetchReply({ page, saved });
	});

type Runtime = PiHost<Web | Store, never>;

export const replyOf = <Needs extends Web | Store>(call: Effect.Effect<Reply, WebError, Needs>) =>
	Effect.matchEffect(call, {
		onFailure: ({ kind, message }) =>
			Effect.map(asJson({ error: kind, message }), (reply) => toolResult({ ...reply, isError: true })),
		onSuccess: (reply) => Effect.succeed(toolResult({ ...reply, isError: false })),
	});

export const webTools = (runtime: Runtime) => [
	defineTool({
		name: "web_search",
		label: "web search",
		description:
			"Search the web. Returns titles, URLs, excerpts and publication dates when available. Use web_fetch to read a result.\n\nCodemode: `JSON.parse(await tools.web_search(args)).results` returns the matches.",
		annotations,
		parameters: SearchParams,
		execute: (_id, params, signal) => runtime.run(replyOf(searchCall(params)), { signal }),
	}),
	defineTool({
		name: "web_fetch",
		label: "web fetch",
		description:
			"Fetch a URL and save the full result to disk. Returns saved paths and a Markdown preview when available.\n\nCodemode: `tools.web_fetch(args)` resolves to a string.",
		annotations,
		parameters: FetchParams,
		execute: (_id, params, signal) => runtime.run(replyOf(fetchCall(params)), { signal }),
	}),
];
