import { expect } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { VerdictRecord, verdictsFolder } from "#src/client/github/index.ts";
import { sessionRoot } from "./world.fixture.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(VerdictRecord));

const verdictsIn = (fs: FileSystem.FileSystem, pr: number) =>
	Effect.gen(function* () {
		const folder = `${verdictsFolder(sessionRoot)}/o/r/${String(pr)}`;
		const names = yield* Effect.orElseSucceed(fs.readDirectory(folder), Arr.empty<string>);
		const files = Arr.sort(Arr.filter(names, Str.endsWith(".json")), Order.String);

		return yield* Effect.forEach(files, (file) =>
			fs.readFileString(`${folder}/${file}`).pipe(Effect.flatMap(decode)),
		);
	}).pipe(Effect.orDie);

interface Expected {
	readonly pr: number;
	readonly expected: ReadonlyArray<object>;
}

export const recordsAre =
	(fs: FileSystem.FileSystem) =>
	({ pr, expected }: Expected) =>
		verdictsIn(fs, pr).pipe(
			Effect.flatMap((records) =>
				Effect.sync(() => {
					expect<ReadonlyArray<object>>(records).toEqual(expected);
				}),
			),
		);
