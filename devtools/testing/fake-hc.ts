import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

export const fakeHc = ({ socket, reply }: { readonly socket: string; readonly reply: string }) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const lines: Array<string> = [];

			const server = Bun.listen({
				unix: socket,
				socket: {
					data: (client, chunk) => {
						const text = chunk.toString();

						lines.push(...Arr.filter(Str.split(text, "\n"), Str.isNonEmpty));
						client.write(`${reply}\n`);
					},
				},
			});

			return { server, lines };
		}),
		({ server }) =>
			Effect.sync(() => {
				server.stop(true);
			}),
	).pipe(Effect.map(({ lines }): ReadonlyArray<string> => lines));
