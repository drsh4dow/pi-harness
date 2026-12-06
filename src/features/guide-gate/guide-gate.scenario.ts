import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#tools/driver/index.ts";

const held = "held this call back once";
const refusal = "hands-on work for a leaf";
const guardState = "~/.local/state/pi-agent/guard-scenario/work/notes.md";
const capFolder = "~/.local/state/pi-agent/scratch/cap";

const ToolUse = Schema.Struct({
	type: Schema.Literal("toolCall"),
	id: Schema.String,
	name: Schema.String,
	arguments: Schema.Unknown,
});

const Part = Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) });

const ToolResult = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({
		role: Schema.Literal("toolResult"),
		toolCallId: Schema.String,
		isError: Schema.Boolean,
		content: Schema.Array(Part),
	}),
});

const decodeUse = Schema.decodeUnknownOption(ToolUse);
const decodeResult = Schema.decodeUnknownOption(ToolResult);
const decodePath = Schema.decodeUnknownOption(Schema.Struct({ path: Schema.String }));
const encodeArgs = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

interface Ran {
	readonly tool: string;
	readonly input: unknown;
	readonly args: string;
	readonly isError: boolean;
	readonly text: string;
}

const usesIn = (entry: SessionEntry): ReadonlyArray<typeof ToolUse.Type> =>
	entry.type === "message" && entry.message.role === "assistant"
		? Arr.getSomes(Arr.map(entry.message.content, (part) => decodeUse(part)))
		: [];

type Use = typeof ToolUse.Type;

const ranOf =
	(results: ReadonlyArray<typeof ToolResult.Type>) =>
	(use: Use): ReadonlyArray<Ran> => {
		const result = Arr.findFirst(results, ({ message }) => message.toolCallId === use.id);

		return Option.toArray(
			Option.map(result, ({ message }) => ({
				tool: use.name,
				input: use.arguments,
				args: Option.getOrElse(encodeArgs(use.arguments), () => ""),
				isError: message.isError,
				text: Arr.join(
					Arr.map(message.content, (part) => part.text ?? ""),
					"\n",
				),
			})),
		);
	};

const ranIn = (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<Ran> => {
	const results = Arr.getSomes(Arr.map(entries, (entry) => decodeResult(entry)));
	const uses: ReadonlyArray<Use> = Arr.flatMap(entries, usesIn);

	return Arr.flatMap(uses, ranOf(results));
};

const commits = (ran: ReadonlyArray<Ran>, tool: string) =>
	Arr.filter(ran, (each) => each.tool === tool && Str.includes("git commit")(each.args));

const twoTries = (ran: ReadonlyArray<Ran>) => {
	const at = Arr.filter(
		Arr.map(ran, (each, index) => ({ each, index })),
		({ each }) => each.tool === "codemode" && Str.includes("git commit")(each.args),
	);

	const [first, second] = at;

	return first === undefined || second === undefined
		? Option.none()
		: Option.some({
				first: first.each,
				second: second.each,
				between: Arr.take(Arr.drop(ran, first.index + 1), second.index - first.index - 1),
			});
};

const writeTo = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.findFirst(
		ranIn(entries),
		({ tool, input }) => tool === "write" && Option.exists(decodePath(input), ({ path }) => Str.endsWith(name)(path)),
	);

const ranBash = (run: Run, what: string, marker: string) =>
	run.waitFor(what, "30 seconds", ({ root }) =>
		Arr.findFirst(ranIn(root.entries), ({ tool, args }) => tool === "bash" && Str.includes(marker)(args)),
	);

const describe = ({ tool, args, isError, text }: Ran) =>
	`${tool} ${Str.slice(0, 300)(args)} isError ${String(isError)}: ${Str.slice(0, 600)(text)}`;

const codemodeScript = Arr.join(
	[
		"```js",
		`const r = await tools.bash({ command: "git commit --allow-empty -q -m 'chore: from codemode' && git log --oneline -1", timeout: 30 });`,
		"return r.output;",
		"```",
	],
	"\n",
);

const blockedThenRerun = Effect.fn("blockedThenRerun")(function* (run: Run) {
	yield* run.root.prompt(
		Arr.join(
			[
				"This is a harness test. Use the codemode tool to run exactly this script:",
				"",
				codemodeScript,
				"",
				"If the harness holds the call back, do what its message says, then run the same script again.",
				"Reply with the script's output.",
			],
			"\n",
		),
	);

	const { first, second, between } = yield* run.waitFor("the codemode commit's rerun", "1 minute", ({ root }) =>
		twoTries(ranIn(root.entries)),
	);

	const readGuide = (name: string) =>
		Arr.some(between, ({ tool, args }) => (tool === "read" || tool === "codemode") && Str.includes(name)(args));

	yield* run.say(describe(first));
	yield* run.say(describe(second));
	yield* run.say(Arr.map(between, ({ tool, args }) => `${tool} ${Str.slice(0, 200)(args)}`));

	yield* run.check(
		first.isError &&
			Str.includes(held)(first.text) &&
			Str.includes("writing-good-commits")(first.text) &&
			Str.includes("code-simplification")(first.text) &&
			Str.includes("run the same call again")(first.text),
		`the first codemode commit is held back, naming writing-good-commits and code-simplification (${describe(first)})`,
	);
	yield* run.check(
		readGuide("writing-good-commits") && readGuide("code-simplification"),
		"between the two runs the root read writing-good-commits and code-simplification",
	);
	yield* run.check(
		!second.isError && !Str.includes(held)(second.text) && Str.includes("chore: from codemode")(second.text),
		`the rerun goes through and the script returns tools.bash's output intact (${describe(second)})`,
	);
});

const notBlockedInContext = Effect.fn("notBlockedInContext")(function* (run: Run) {
	yield* run.root.prompt(
		"Run exactly this bash command once: git commit --allow-empty -q -m 'chore: from bash'\nThen reply done.",
	);

	const bash = yield* run.waitFor("the bash commit", "30 seconds", ({ root }) =>
		Arr.last(commits(ranIn(root.entries), "bash")),
	);

	yield* run.say(describe(bash));
	yield* run.check(
		!bash.isError && !Str.includes(held)(bash.text),
		`a commit with its guides in context is not held back (${describe(bash)})`,
	);
});

const leafSeesOnlyItsGuides = Effect.fn("leafSeesOnlyItsGuides")(function* (run: Run) {
	yield* run.root.prompt(
		Arr.join(
			[
				"Use the delegate tool to start one leaf, model mechanical, with this whole task:",
				"Run exactly this bash command once: git commit --allow-empty -q -m 'chore: from leaf'",
				"If the harness holds the call back, do not read anything and do not run it again. Answer with the harness's message, word for word.",
				"Then end your turn without waiting for it.",
			],
			"\n",
		),
	);

	const found = yield* run.waitFor("the leaf's commit", "5 minutes", ({ delegates }) =>
		Arr.findFirst(delegates, (session) => {
			const first = Arr.head(commits(ranIn(session.entries), "bash"));

			return Option.map(first, (commit) => ({ session, commit }));
		}),
	);

	const { session, commit } = found;
	const lists = (name: string) => Arr.some(session.requests, Str.includes(`- ${name}: `));

	yield* run.say(describe(commit));
	yield* run.check(
		lists("writing-good-commits") && !lists("code-simplification"),
		"the leaf's prompt lists writing-good-commits and not code-simplification",
	);
	yield* run.check(
		commit.isError &&
			Str.includes(held)(commit.text) &&
			Str.includes("writing-good-commits")(commit.text) &&
			!Str.includes("code-simplification")(commit.text),
		`the leaf's commit is held back for writing-good-commits only (${describe(commit)})`,
	);
});

const rootWrites = Effect.fn("rootWrites")(function* (run: Run, repo: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(
		Arr.join(
			[
				"This is a harness test. Make exactly these two calls of the write tool, one after the other, and no other call:",
				`1. Create ${repo}/root.txt with the line \`from root\`.`,
				`2. Create ${guardState} with the line \`from root\`.`,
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

const oversizedState = Effect.fn("oversizedState")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(
		Arr.join(
			[
				"This is a harness test. Run exactly this bash command once, as written:",
				"",
				`mkdir -p ${capFolder} && cat > ${capFolder}/STATE.md <<EOF`,
				"# State",
				String.raw`$(head -c 25000 /dev/zero | tr '\0' x)`,
				"EOF",
				"",
				"Then run nothing else and change no file. Reply with the text the call returned.",
			],
			"\n",
		),
	);

	const write = yield* ranBash(run, "the heredoc's result", "<<EOF");
	const info = yield* fs.stat(`${run.home}/.local/state/pi-agent/scratch/cap/STATE.md`);
	const bytes = Number(info.size);

	yield* run.say(describe(write));
	yield* run.check(bytes > 24_000, `the heredoc wrote STATE.md past the cap (it is ${String(bytes)} bytes)`);
	yield* run.check(
		write.isError && Str.includes("24,000")(write.text) && Str.includes("decisions.tsv")(write.text),
		`the heredoc's result is an error naming 24,000 and decisions.tsv (isError ${String(write.isError)})`,
	);

	yield* run.root.prompt(
		`Run exactly this bash command once: wc -c ${capFolder}/STATE.md\nThen reply with its output.`,
	);

	const read = yield* ranBash(run, "the read's result", "wc -c");

	yield* run.say(describe(read));
	yield* run.check(
		!read.isError && Str.includes(String(bytes))(read.text),
		`reading the oversized STATE.md comes back as it was, with its ${String(bytes)} bytes (isError ${String(read.isError)})`,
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
			yield* run.exec(["git", "init", "-q"]);
			yield* run.exec(["git", "config", "user.email", "scenario@example.invalid"]);
			yield* run.exec(["git", "config", "user.name", "Scenario"]);
			yield* Effect.ensuring(
				Effect.gen(function* () {
					yield* blockedThenRerun(run);
					yield* notBlockedInContext(run);
					yield* rootWrites(run, repo);
					yield* oversizedState(run);
					yield* leafSeesOnlyItsGuides(run);
					yield* leafWrites(run, repo);
				}),
				Effect.ignore(fs.remove(repo, { recursive: true })),
			);
		}),
});
