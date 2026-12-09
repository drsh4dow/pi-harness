import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { sha256Hex } from "./hash.ts";

const vectors = [
	["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
	["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
	[
		"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
		"248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
	],
	["é😀", "1184d1f608158eea09d297565575892231550c403aaa913008d867a97cfd5c76"],
] as const;

test("sha256Hex is the lowercase hex SHA-256 of the text's UTF-8 bytes", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const digests = yield* Effect.forEach(vectors, ([text]) => sha256Hex(text));

			expect(digests).toEqual(Arr.map(vectors, ([, digest]) => digest));
		}),
	));
