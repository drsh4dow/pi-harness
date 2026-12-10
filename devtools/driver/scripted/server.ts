import * as Effect from "effect/Effect";

export const fakeServer = (answer: (body: string) => Response) =>
	Effect.acquireRelease(
		Effect.sync(() =>
			Bun.serve({
				port: 0,
				fetch: (request) => Effect.promise(() => request.text()).pipe(Effect.map(answer), Effect.runPromise),
			}),
		),
		(server) => Effect.promise(() => server.stop(true)),
	);
