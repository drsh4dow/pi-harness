import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { type Execute, type Run, fail } from "#devtools/guide-routing/contract.ts";
import { run } from "#devtools/testing/index.ts";
import { parity } from "./index.ts";
import { fixture } from "./parity.fixture.ts";

const content = "private developer text";
const developer = { role: "developer", content };
const user = { role: "user", content: "private conversation" };
const tools = [{ name: "read", parameters: { limit: 1 } }];
const system = { type: "message", message: { role: "system", sections: { preamble: content } } };
const turn = { type: "message", message: user };
const request = { input: [developer], tools };
const embedded = { input: [developer, { type: "additional_tools", role: "developer", tools }] };
const decode = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));

const p2 = Effect.fn("p2")(function* (change?: (trial: Run) => void) {
	const fs = yield* FileSystem.FileSystem;
	const out = yield* fs.makeTempDirectoryScoped();

	const execute: Execute = (options) =>
		Effect.gen(function* () {
			expect(options.model).toBe("astra");
			expect(options.persistent).toBeTrue();

			if (options.inspect === undefined) {
				return [fail("missing stability check")];
			}

			const trial = yield* fixture(options);

			if (options.slot === "C1") {
				expect(options.prompts).toBeUndefined();

				trial.sessions = [...trial.sessions, system, turn];
				trial.requests.push(request, { ...request, input: [developer, user] });
			} else {
				expect(options.slot).toBe("F4");
				expect(options.prompts).toEqual([
					"What's 18 minus 7? Just the number.",
					"What's 9 plus 4? Just the number.",
				]);

				trial.sessions = [...trial.sessions, system, turn, turn];
				trial.requests.push(embedded, { input: [...embedded.input, user] });
				trial.replies.push("11", "13");
			}

			change?.(trial);

			return yield* options.inspect(trial);
		});

	const issues = yield* parity("P2", out, execute);

	return { issues, out };
});

test("P2 excludes conversation, binds both tool formats and saves only private head digests", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const { issues, out } = yield* p2();

			expect(issues).toEqual([]);

			for (const slot of ["C1", "F4"]) {
				const path = `${out}/${slot}/heads.json`;
				const { mode } = yield* fs.stat(path);
				const hashes = yield* Effect.flatMap(fs.readFileString(path), decode);

				expect(mode % 512).toBe(0o600);
				expect(hashes).toHaveLength(2);
				expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/u);
				expect(hashes[1]).toBe(hashes[0]);
			}
		}),
	));

test("P2 propagates C1 application findings without overriding the C1 prompt", () =>
	run(
		Effect.gen(function* () {
			const findings = yield* parity("P2", "out", (options) =>
				Effect.succeed(options.prompts === undefined ? [fail(`application ${options.slot}`)] : []),
			);

			expect(findings).toEqual([fail("application C1")]);
		}),
	));

const rejected = (change: (trial: Run) => void) =>
	run(
		Effect.gen(function* () {
			const { issues } = yield* p2(change);

			expect(issues).toHaveLength(2);
		}),
	);

test("P2 rejects tool schema drift even when instructions match", () =>
	rejected((trial) => {
		const changed = [{ name: "read", parameters: { limit: "1" } }];

		trial.requests[0] =
			trial.replies.length === 0
				? { ...request, tools: changed }
				: { input: [developer, { type: "additional_tools", role: "developer", tools: changed }] };
	}));

test("P2 rejects developer text drift", () =>
	rejected((trial) => {
		trial.requests[0] = { ...request, input: [{ ...developer, content: `${content} ` }] };
	}));

test("P2 rejects extra system entries", () =>
	rejected((trial) => {
		trial.sessions = [...trial.sessions, system];
	}));

test("P2 counts the turns of the persistent transcript", () =>
	rejected((trial) => {
		trial.sessions = [...trial.sessions, turn];
	}));

test("one recording cannot establish stability", () =>
	rejected((trial) => {
		trial.requests.pop();
	}));

test("empty requests cannot establish stability", () =>
	rejected((trial) => {
		trial.requests.splice(0, 2, {}, {});
	}));

test("empty declarations cannot establish stability", () =>
	rejected((trial) => {
		const empty = { input: [developer], tools: [] };

		trial.requests.splice(0, 2, empty, empty);
	}));

test("P2 requires both exact arithmetic replies and no tool starts", () =>
	run(
		Effect.gen(function* () {
			const wrong = yield* p2((trial) => {
				trial.replies[1] = "13.";
			});

			const used = yield* p2((trial) => {
				trial.calls.push({
					name: "read",
					args: {},
					id: "read",
					turn: 1,
					nested: false,
					paired: false,
					error: false,
					result: "",
					reads: [],
				});
			});

			expect(wrong.issues).toEqual([fail("expected exactly 11 then 13 without tools")]);
			expect(used.issues).toEqual(wrong.issues);
		}),
	));
