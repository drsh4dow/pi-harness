import { expect, test } from "bun:test";

import type { MessageEndEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { assistantReply, fakePiEvents, scratchFolder } from "#devtools/testing/index.ts";
import { childExtensions } from "#src/features/owned-work/index.ts";
import { usageLedger } from "./index.ts";

const scratch = scratchFolder("usage-ledger-feature");

type Message = MessageEndEvent["message"];

interface Handlers {
	message_end: (event: { readonly message: Message }) => Promise<void> | undefined;
	session_shutdown: () => Promise<void>;
}

const loaded = (dir: string) => {
	const { on, handlerOf } = fakePiEvents<Handlers>();

	usageLedger(dir)({ on });

	return { ended: (message: Message) => handlerOf("message_end")({ message }), quit: handlerOf("session_shutdown") };
};

const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

const pricedAt = (total: number) => ({ ...zero, cost: { ...zero, total } });

const noon = Date.UTC(2026, 10, 10, 12);

const reply = assistantReply({ text: "ok", provider: "openai", timestamp: noon, usage: pricedAt(0.125) });

const linesIn = (dir: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const made = yield* fs.exists(dir);

		return made ? yield* fs.readFileString(`${dir}/2026-11-10.tsv`) : "no ledger folder";
	});

test("an assistant reply lands in its day's ledger file, and the hook leaves the reply as it is", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${scratch}/recorded/usage-ledger`;
			const { ended, quit } = loaded(dir);
			const first = yield* Effect.promise(() => Promise.resolve(ended(reply)));
			const second = yield* Effect.promise(() => Promise.resolve(ended({ ...reply, provider: "ultra-a" })));

			yield* Effect.promise(quit);

			const lines = yield* linesIn(dir);

			expect([first, second]).toEqual([undefined, undefined]);
			expect(lines).toBe(`${String(noon)}\topenai\t0.125\n${String(noon)}\tultra-a\t0.125\n`);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const unpriced: ReadonlyArray<{ readonly name: string; readonly message: Message }> = [
	{ name: "a user message", message: { role: "user", content: "hi", timestamp: noon } },
	{
		name: "a tool result",
		message: { role: "toolResult", toolCallId: "t1", toolName: "bash", content: [], isError: false, timestamp: noon },
	},
	{
		name: "a custom message",
		message: { role: "custom", customType: "note", content: "hi", display: false, timestamp: noon },
	},
];

test.each(unpriced)("$name is not a reply, so the hook returns at once and records nothing", ({ message }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${scratch}/${message.role}/usage-ledger`;
			const { ended, quit } = loaded(dir);
			const returned = ended(message);

			yield* Effect.promise(quit);

			const lines = yield* linesIn(dir);

			expect(returned).toBeUndefined();
			expect(lines).toBe("no ledger folder");
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("a reply whose cost is not a number is not recorded", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${scratch}/unpriced/usage-ledger`;
			const { ended, quit } = loaded(dir);
			const returned = ended({ ...reply, usage: pricedAt(Number.NaN) });

			yield* Effect.promise(quit);

			const lines = yield* linesIn(dir);

			expect(returned).toBeUndefined();
			expect(lines).toBe("no ledger folder");
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a reply aborted before it used a token or a cent, as a prompt capture's are, is not recorded", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${scratch}/aborted-unbilled/usage-ledger`;
			const { ended, quit } = loaded(dir);
			const returned = ended({ ...reply, stopReason: "aborted", usage: pricedAt(0) });

			yield* Effect.promise(quit);

			const lines = yield* linesIn(dir);

			expect(returned).toBeUndefined();
			expect(lines).toBe("no ledger folder");
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const billed: ReadonlyArray<{
	readonly name: string;
	readonly folder: string;
	readonly usd: number;
	readonly message: Message;
}> = [
	{
		name: "an aborted reply that used tokens but cost nothing",
		folder: "aborted-tokens",
		usd: 0,
		message: { ...reply, stopReason: "aborted", usage: { ...pricedAt(0), totalTokens: 12 } },
	},
	{
		name: "an aborted reply that cost money",
		folder: "aborted-priced",
		usd: 0.125,
		message: { ...reply, stopReason: "aborted", usage: pricedAt(0.125) },
	},
	{
		name: "a completed reply that cost nothing",
		folder: "completed-free",
		usd: 0,
		message: { ...reply, usage: pricedAt(0) },
	},
];

test.each(billed)("$name is recorded", ({ folder, usd, message }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${scratch}/${folder}/usage-ledger`;
			const { ended, quit } = loaded(dir);

			yield* Effect.promise(() => Promise.resolve(ended(message)));
			yield* Effect.promise(quit);

			const lines = yield* linesIn(dir);

			expect(lines).toBe(`${String(noon)}\topenai\t${String(usd)}\n`);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("a ledger that cannot be written does not fail the turn", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const blocker = `${scratch}/a-file`;

			yield* fs.writeFileString(blocker, "");

			const { ended, quit } = loaded(`${blocker}/usage-ledger`);
			const returned = yield* Effect.promise(() => Promise.resolve(ended(reply)));

			yield* Effect.promise(quit);

			const kept = yield* fs.readFileString(blocker);

			expect(returned).toBeUndefined();
			expect(kept).toBe("");
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("delegates load the recorder too", () => {
	expect(Arr.filter(childExtensions, Str.endsWith("/extensions/usage-ledger/index.ts"))).toHaveLength(1);
});
