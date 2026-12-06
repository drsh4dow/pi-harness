import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#tools/driver/index.ts";

const held = "held this call back once";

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
const encodeArgs = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

interface Ran {
	readonly tool: string;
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

const describe = ({ tool, isError, text }: Ran) => `${tool} isError ${String(isError)}: ${Str.slice(0, 600)(text)}`;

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

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	play: (run) =>
		Effect.gen(function* () {
			yield* run.exec(["git", "init", "-q"]);
			yield* run.exec(["git", "config", "user.email", "scenario@example.invalid"]);
			yield* run.exec(["git", "config", "user.name", "Scenario"]);
			yield* blockedThenRerun(run);
			yield* notBlockedInContext(run);
			yield* leafSeesOnlyItsGuides(run);
		}),
});
