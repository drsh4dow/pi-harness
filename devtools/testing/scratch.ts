import { afterAll, beforeAll } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

export const scratchFolder = (name: string): string => {
	const scratch = `${Bun.env["TMPDIR"] ?? "/tmp"}/${name}-${String(process.pid)}`;

	beforeAll(() =>
		FileSystem.FileSystem.pipe(
			Effect.flatMap((fs) =>
				Effect.andThen(
					fs.remove(scratch, { recursive: true, force: true }),
					fs.makeDirectory(scratch, { recursive: true }),
				),
			),
			Effect.provide(NodeServices.layer),
			Effect.runPromise,
		),
	);

	afterAll(() =>
		FileSystem.FileSystem.pipe(
			Effect.flatMap((fs) => fs.remove(scratch, { recursive: true })),
			Effect.provide(NodeServices.layer),
			Effect.runPromise,
		),
	);

	return scratch;
};
