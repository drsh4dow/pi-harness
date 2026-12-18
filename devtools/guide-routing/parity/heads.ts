import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { save } from "#devtools/guide-routing/commands.ts";
import { type Row, type Run, fail } from "#devtools/guide-routing/contract.ts";
import { sha256Hex } from "#src/primitives/hash.ts";

const record = Schema.Record(Schema.String, Schema.Unknown);
const rows = Schema.is(Schema.Array(Schema.JsonObject));
const isMessage = Schema.is(Schema.Struct({ type: Schema.Literal("message"), message: record }));
const sectionsOf = Schema.decodeUnknownEffect(Schema.Record(Schema.String, Schema.String));

export const transcript = Effect.fn("transcript")(function* (run: Run) {
	const messages = Arr.filter(run.sessions, isMessage);
	const systems = Arr.filter(messages, ({ message }) => message["role"] === "system");
	const users = Arr.filter(messages, ({ message }) => message["role"] === "user");
	const system = systems[0]?.message;

	if (system === undefined || systems.length !== 1) {
		return yield* Effect.fail(fail(`expected one system entry, found ${String(systems.length)}`));
	}

	if (system["content"] !== undefined && system["content"] !== "") {
		return yield* Effect.fail(fail("opaque system content"));
	}

	const sections = yield* sectionsOf(system["sections"]).pipe(
		Effect.mapError(() => fail("invalid transcript sections")),
	);

	const text = Arr.join(Rec.values(sections), "\n\n");

	if (text === "") {
		return yield* Effect.fail(fail("empty transcript sections"));
	}

	return { sections, text, systems: systems.length, users: users.length };
});

const instructions = (item: Row) =>
	item["role"] === "system" ||
	item["role"] === "developer" ||
	item["type"] === "additional_tools" ||
	item["type"] === "tool_search_output";

const developer = Effect.fn("developer")(function* (request: Row) {
	const { input } = request;
	const head = rows(input) ? Arr.filter(input, instructions) : [];
	const blocks = Arr.filter(head, (item) => "content" in item);
	const content = blocks[0]?.["content"];

	if (blocks.length !== 1 || blocks[0]?.["role"] !== "developer" || !Schema.is(Schema.NonEmptyString)(content)) {
		return yield* Effect.fail(fail("expected developer head"));
	}

	return { head, content };
});

const claudeIdentity = "You are Claude Code, Anthropic's official CLI for Claude.";
const anthropic = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ text: Schema.String })));

export const wireText = Effect.fn("wireText")(function* (run: Run) {
	const [request] = run.requests;

	if (request === undefined || run.requests.length !== 1) {
		return yield* Effect.fail(fail("expected one aborted request"));
	}

	if (run.model === "opus") {
		const blocks = yield* anthropic(request["system"]).pipe(Effect.mapError(() => fail("expected Anthropic blocks")));
		const body = blocks[0]?.text === claudeIdentity ? Arr.drop(blocks, 1) : blocks;

		return Arr.join(
			Arr.map(body, ({ text }) => text),
			"\n",
		);
	}

	if (request["instructions"] !== undefined && request["instructions"] !== "") {
		return yield* Effect.fail(fail("unexpected wire instructions"));
	}

	return (yield* developer(request)).content;
});

const declared = Schema.is(Schema.NonEmptyArray(Schema.Struct({ name: Schema.NonEmptyString })));
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const fingerprint = Effect.fn("fingerprint")(function* (request: Row) {
	const { head } = yield* developer(request);
	const { tools } = request;

	if (!declared(tools) && !Arr.some(head, (item) => declared(item["tools"]))) {
		return yield* Effect.fail(fail("missing tool declarations"));
	}

	const text = yield* encode([request["instructions"], head, tools]).pipe(
		Effect.mapError(() => fail("invalid request head")),
	);

	return yield* sha256Hex(text);
});

export const stability = Effect.fn("stability")(
	function* (run: Run, turns: 1 | 2) {
		const { systems, users } = yield* transcript(run);
		const hashes = yield* Effect.forEach(run.requests, fingerprint);

		yield* save(`${run.out}/heads.json`, hashes).pipe(Effect.mapError(() => fail("could not save head hashes")));
		yield* save(`${run.out}/stability.json`, { systems, users, calls: run.calls.length }).pipe(
			Effect.mapError(() => fail("could not save session counts")),
		);

		if (users !== turns) {
			return [fail(`expected ${String(turns)} persistent user turns`)];
		}

		if (hashes.length < 2 || new Set(hashes).size !== 1) {
			return [fail("expected at least two identical request heads and tool declarations")];
		}

		if (turns === 2 && (!Equal.equals(run.replies, ["11", "13"]) || run.calls.length > 0)) {
			return [fail("expected exactly 11 then 13 without tools")];
		}

		return [];
	},
	Effect.match({ onFailure: Arr.of, onSuccess: (findings) => findings }),
);
