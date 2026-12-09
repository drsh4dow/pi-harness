import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { linesOf } from "#src/primitives/text.ts";

export const fakeHc = ({ socket, reply }: { readonly socket: string; readonly reply: string }) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const lines: Array<string> = [];

			const server = Bun.listen({
				unix: socket,
				socket: {
					data: (client, chunk) => {
						const text = chunk.toString();

						lines.push(...linesOf(text));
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

const Labels = Schema.Record(Schema.String, Schema.String);

const LabelRequest = Schema.fromJsonString(
	Schema.Struct({ method: Schema.String, params: Schema.Struct({ terminal: Schema.String, labels: Labels }) }),
);

export const labelRequests = (lines: ReadonlyArray<string>) =>
	Effect.forEach(lines, (line) => Schema.decodeEffect(LabelRequest)(line));
