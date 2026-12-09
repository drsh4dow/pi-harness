import * as Effect from "effect/Effect";
import type * as Headers from "effect/http/Headers";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";

export type Reply = (body: string, headers: Headers.Headers) => Response;

export type Routes = Readonly<Record<string, Reply>>;

export const fakeTransport = (routes: Routes): Layer.Layer<HttpClient.HttpClient> =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request, url) => {
			const key = `${request.method} ${url.origin}${url.pathname}${url.search}`;
			const reply = routes[key];

			const body = Match.value(request.body).pipe(
				Match.tag("Uint8Array", ({ body: bytes }) => new TextDecoder().decode(bytes)),
				Match.orElse(() => ""),
			);

			return reply === undefined
				? Effect.die(`no route for ${key}`)
				: Effect.succeed(HttpClientResponse.fromWeb(request, reply(body, request.headers)));
		}),
	);
