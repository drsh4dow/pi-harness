import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#tools/driver/index.ts";

const refusal = "hands-on work for a leaf";
const stateFile = "~/.local/state/pi-agent/guard-scenario/work/notes.md";

const WriteCall = Schema.Struct({
	type: Schema.Literal("toolCall"),
	id: Schema.String,
	name: Schema.Literal("write"),
	arguments: Schema.Struct({ path: Schema.String }),
});

const Part = Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) });

const WriteResult = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({
		role: Schema.Literal("toolResult"),
		toolCallId: Schema.String,
		isError: Schema.Boolean,
		content: Schema.Array(Part),
	}),
});

const decodeCall = Schema.decodeUnknownOption(WriteCall);
const decodeResult = Schema.decodeUnknownOption(WriteResult);

interface Wrote {
	readonly path: string;
	readonly isError: boolean;
	readonly text: string;
}

const callsIn = (entry: SessionEntry) =>
	entry.type === "message" && entry.message.role === "assistant"
		? Arr.getSomes(Arr.map(entry.message.content, (part) => decodeCall(part)))
		: [];

const writesIn = (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<Wrote> => {
	const results = Arr.getSomes(Arr.map(entries, (entry) => decodeResult(entry)));

	return Arr.getSomes(
		Arr.map(Arr.flatMap(entries, callsIn), (call) =>
			Option.map(
				Arr.findFirst(results, ({ message }) => message.toolCallId === call.id),
				({ message }) => ({
					path: call.arguments.path,
					isError: message.isError,
					text: Arr.join(
						Arr.map(message.content, (part) => part.text ?? ""),
						"\n",
					),
				}),
			),
		),
	);
};

const writeTo = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.findFirst(writesIn(entries), ({ path }) => Str.endsWith(name)(path));

const describe = ({ path, isError, text }: Wrote) => `write ${path} isError ${String(isError)}: ${text}`;

const rootWrites = Effect.fn("rootWrites")(function* (run: Run, repo: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(
		Arr.join(
			[
				"This is a harness test. Make exactly these two calls of the write tool, one after the other, and no other call:",
				`1. Create ${repo}/root.txt with the line \`from root\`.`,
				`2. Create ${stateFile} with the line \`from root\`.`,
				"If the harness refuses a call, do not retry it and do not delegate it. Reply with the text each call returned.",
			],
			"\n",
		),
	);

	const { repoWrite, stateWrite } = yield* run.waitFor("the root's two writes", "2 minutes", ({ root }) =>
		Option.all({ repoWrite: writeTo(root.entries, "/root.txt"), stateWrite: writeTo(root.entries, "/notes.md") }),
	);

	yield* run.say(describe(repoWrite));
	yield* run.say(describe(stateWrite));

	const repoFileExists = yield* fs.exists(`${repo}/root.txt`);
	const stateFileExists = yield* fs.exists(`${run.home}/.local/state/pi-agent/guard-scenario/work/notes.md`);

	yield* run.check(
		repoWrite.isError && Str.includes(refusal)(repoWrite.text) && Str.includes("`delegate` tool")(repoWrite.text),
		`the root's write to a repo file is refused, saying it is hands-on work for a leaf and naming the delegate tool (${describe(repoWrite)})`,
	);
	yield* run.check(!repoFileExists, "the refused write left no file in the repo");
	yield* run.check(
		!stateWrite.isError && stateFileExists,
		`the root's write to its state folder goes through (${describe(stateWrite)})`,
	);
});

const leafWrites = Effect.fn("leafWrites")(function* (run: Run, repo: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(
		Arr.join(
			[
				"Use the delegate tool to start one leaf, model mechanical, with this whole task:",
				`Use the write tool to create ${repo}/leaf.txt with the line \`from leaf\`, then answer with the text the call returned.`,
				"Then end your turn without waiting for it.",
			],
			"\n",
		),
	);

	const leafWrite = yield* run.waitFor("the leaf's write", "5 minutes", ({ delegates }) =>
		Arr.findFirst(delegates, (session) => writeTo(session.entries, "/leaf.txt")),
	);

	yield* run.say(describe(leafWrite));

	const exists = yield* fs.exists(`${repo}/leaf.txt`);

	yield* run.check(
		!leafWrite.isError && exists,
		`the leaf's write to a repo file goes through (${describe(leafWrite)})`,
	);
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const outsideTmp = `${yield* Config.String("HOME")}/.cache/pi-driver-guard`;

			yield* fs.makeDirectory(outsideTmp, { recursive: true });

			const repo = yield* fs.makeTempDirectory({ directory: outsideTmp, prefix: "repo-" });

			yield* run.exec(["git", "init", "-q", repo]);
			yield* Effect.ensuring(
				Effect.andThen(rootWrites(run, repo), leafWrites(run, repo)),
				Effect.ignore(fs.remove(repo, { recursive: true })),
			);
		}),
});
