import * as Effect from "effect/Effect";

export const fakeServer = (answer: (body: string) => Response) =>
	Effect.acquireRelease(
		Effect.sync(() =>
			Bun.serve({
				port: 0,
				fetch: (request) =>
					Effect.runPromise(
						Effect.map(
							Effect.promise(() => request.text()),
							answer,
						),
					),
			}),
		),
		(server) => Effect.promise(() => server.stop(true)),
	);
