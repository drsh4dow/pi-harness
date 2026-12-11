import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export const Limit = Schema.Int.pipe(
	Schema.check(Schema.isBetween({ minimum: 1, maximum: 10 })),
	Schema.brand("Limit"),
);

export type Limit = typeof Limit.Type;

export interface SearchRequest {
	readonly query: string;
	readonly limit: Limit;
	readonly domains: ReadonlyArray<string>;
	readonly since: Option.Option<string>;
}

export interface Hit {
	readonly title: string;
	readonly url: string;
	readonly published: Option.Option<string>;
	readonly highlights: ReadonlyArray<string>;
}

export interface Hits {
	readonly hits: ReadonlyArray<Hit>;
	readonly costUsd: Option.Option<number>;
}

export interface Content {
	readonly title: Option.Option<string>;
	readonly text: string;
}

type Endpoint = "search" | "contents";

export interface Charge {
	readonly endpoint: Endpoint;
	readonly usd: number;
}

export class ExaError extends Schema.TaggedError<ExaError, { readonly brand: unique symbol }>()("ExaError", {
	message: Schema.String,
}) {}

export class Exa extends Context.Service<
	Exa,
	{
		readonly hasKey: boolean;
		readonly search: (request: SearchRequest) => Effect.Effect<Hits, ExaError>;
		readonly contents: (url: string) => Effect.Effect<Option.Option<Content>, ExaError>;
	}
>()("pi-harness/client/web/exa/Exa") {}

export class ExaCharges extends Context.Service<
	ExaCharges,
	{ readonly record: (charge: Charge) => Effect.Effect<void> }
>()("pi-harness/client/web/exa/ExaCharges") {}

const Result = Schema.Struct({
	title: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
	url: Schema.String,
	publishedDate: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
	highlights: Schema.String.pipe(Schema.Array, Schema.optionalKey),
	text: Schema.optionalKey(Schema.String),
});

const Answer = Schema.Struct({
	results: Schema.Array(Result),
	costDollars: Schema.optionalKey(Schema.Struct({ total: Schema.Finite })),
});

type Result = typeof Result.Type;

type Answer = typeof Answer.Type;

interface SearchBody {
	readonly query: string;
	readonly type: "auto";
	readonly numResults: number;
	readonly includeDomains: ReadonlyArray<string> | undefined;
	readonly startPublishedDate: string | undefined;
	readonly contents: { readonly highlights: true };
}

interface ContentsBody {
	readonly urls: readonly [string];
	readonly text: true;
	readonly maxAgeHours: 1;
	readonly livecrawlTimeout: number;
}

const searchBody = ({ query, limit, domains, since }: SearchRequest): SearchBody => ({
	query,
	type: "auto",
	numResults: limit,
	includeDomains: Arr.isReadonlyArrayNonEmpty(domains) ? domains : undefined,
	startPublishedDate: Option.getOrUndefined(since),
	contents: { highlights: true },
});

const titleOf = (result: Result) => Option.filter(Option.fromNullishOr(result.title), Str.isNonEmpty);

const hitOf = (result: Result): Hit => ({
	title: Option.getOrElse(titleOf(result), () => result.url),
	url: result.url,
	published: Option.map(Option.fromNullishOr(result.publishedDate), Str.takeLeft(10)),
	highlights: Arr.take(result.highlights ?? [], 2),
});

const hitsOf = (answer: Answer): Hits => ({
	hits: Arr.map(answer.results, hitOf),
	costUsd: Option.map(Option.fromUndefinedOr(answer.costDollars), ({ total }) => total),
});

const chargeOf = (endpoint: Endpoint, answer: Answer): Option.Option<Charge> =>
	Option.fromUndefinedOr(answer.costDollars).pipe(
		Option.filter(({ total }) => total > 0),
		Option.map(({ total }) => ({ endpoint, usd: total })),
	);

const contentOf = (answer: Answer): Option.Option<Content> =>
	Option.flatMap(Arr.head(answer.results), (result) =>
		Option.fromUndefinedOr(result.text).pipe(
			Option.filter((text) => Str.isNonEmpty(Str.trim(text))),
			Option.map((text) => ({ title: titleOf(result), text })),
		),
	);

const failed = (cause: unknown) => ExaError.make({ message: `Exa: ${String(cause)}` });

const noKey = ExaError.make({ message: "EXA_API_KEY is not set" });

const resilient = (http: HttpClient.HttpClient) =>
	http.pipe(
		HttpClient.filterStatusOk,
		HttpClient.retryTransient({
			retryOn: "errors-and-responses",
			times: 3,
			schedule: Schedule.exponential("500 millis"),
		}),
	);

const decodeAnswer = (text: string) =>
	Schema.decodeEffect(Schema.fromJsonString(Answer))(text).pipe(Effect.mapError(failed));

interface ExaSetup {
	readonly key: Option.Option<Redacted.Redacted>;
	readonly base: string;
}

const make = ({ key, base }: ExaSetup) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient;
		const client = resilient(http);
		const charges = yield* ExaCharges;

		const recordCharge = (endpoint: Endpoint) => (answer: Answer) =>
			Option.match(chargeOf(endpoint, answer), { onNone: () => Effect.void, onSome: charges.record });

		const post = (endpoint: Endpoint, body: SearchBody | ContentsBody) =>
			Option.match(key, {
				onNone: () => Effect.fail(noKey),
				onSome: (secret) =>
					HttpClientRequest.post(`${base}/${endpoint}`).pipe(
						HttpClientRequest.setHeader("x-api-key", Redacted.value(secret)),
						HttpClientRequest.bodyJsonUnsafe(body),
						client.execute,
						Effect.flatMap((response) => response.text),
						Effect.mapError(failed),
						Effect.flatMap(decodeAnswer),
						Effect.tap(recordCharge(endpoint)),
					),
			});

		return Exa.of({
			hasKey: Option.isSome(key),
			search: (request) => Effect.map(post("search", searchBody(request)), hitsOf),
			contents: (url) =>
				Effect.map(
					post("contents", { urls: [url], text: true, maxAgeHours: 1, livecrawlTimeout: 15_000 }),
					contentOf,
				),
		});
	});

const exaBaseUrl = "https://api.exa.ai";

const exaLayerOf = (setup: ExaSetup): Layer.Layer<Exa, never, HttpClient.HttpClient | ExaCharges> =>
	Layer.effect(Exa, make(setup));

export const exaLayerWith = (
	key: Option.Option<Redacted.Redacted>,
): Layer.Layer<Exa, never, HttpClient.HttpClient | ExaCharges> => exaLayerOf({ key, base: exaBaseUrl });

const exaConfig = Config.all({
	key: Config.option(Config.Redacted("EXA_API_KEY")),
	base: Config.withDefault(Config.String("EXA_BASE_URL"), exaBaseUrl),
});

export const exaLayer: Layer.Layer<Exa, never, HttpClient.HttpClient | ExaCharges> = Layer.unwrap(
	exaConfig.pipe(
		Effect.orElseSucceed((): ExaSetup => ({ key: Option.none(), base: exaBaseUrl })),
		Effect.map(exaLayerOf),
	),
);
