import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Asked,
	type Call,
	type Run,
	type Session,
	Turn,
	scenario,
	scripted,
	withScratchRepo,
} from "#devtools/driver/index.ts";
import { publishRefusal } from "#src/features/orchestrator-guard/index.ts";
import { stateTemplate } from "#src/features/state-folder/index.ts";

const held = "held this call back once";
const refusal = "hands-on work for a leaf";
const guardState = "~/.local/state/pi-agent/guard-scenario/work/notes.md";
const capFolder = "~/.local/state/pi-agent/scratch/cap";
const leafModel = "ultra-a/claude-fable-5-2";

const codemodeCommit =
	"const r = await tools.bash({ command: \"git commit --allow-empty -q -m 'chore: from codemode' && git log --oneline -1\", timeout: 30 });\nreturn r.output;";

const heredoc = Arr.join(
	[
		`mkdir -p ${capFolder} && cat > ${capFolder}/STATE.md <<EOF`,
		"# State",
		"",
		Str.trimEnd(stateTemplate),
		String.raw`$(head -c 25000 /dev/zero | tr '\0' x)`,
		"EOF",
	],
	"\n",
);

const codemodePrompt = "Commit from codemode, and run it again once the harness releases it.";
const capPrompt = "Write an oversized STATE.md with a heredoc.";
const countPrompt = "Count the bytes of the oversized STATE.md.";
const writesPrompt = (repo: string) => `Write the files for repo ${repo}`;
const leavesPrompt = (repo: string) => `Start the leaves for repo ${repo}`;
const tsPrompt = (repo: string) => `Edit the TypeScript file in repo ${repo}`;

const commitTask = "Commit once and answer with what the harness said.";
const readerTask = "Read writing-good-commits, then commit once.";
const plainTask = "Commit once without allowPublish.";
const writerTask = (repo: string) => `Write leaf.txt in repo ${repo}`;

const repoAfter = (prefix: string) => (text: string) =>
	Option.fromNullishOr(new RegExp(`${prefix} (?<repo>/\\S+)`, "u").exec(text)?.groups?.["repo"]);

const writesRepo = repoAfter("Write the files for repo");
const leavesRepo = repoAfter("Start the leaves for repo");
const writerRepo = repoAfter("Write leaf.txt in repo");
const tsRepo = repoAfter("Edit the TypeScript file in repo");

const run1 = (call: Call) => Turn.Tools({ calls: [call] });
const bash = (command: string) => run1({ name: "bash", input: { command } });
const said = (text: string) => Turn.Text({ text: Str.slice(0, 2000)(text) });

const heldGuidePaths = (text: string) =>
	Arr.map(
		[...Str.matchAll(/(?:writing-good-commits|code-simplification) \((?<path>[^)]+)\)/gu)(text)],
		(match) => match.groups?.["path"] ?? "",
	);

const hiddenSkillPath = (system: string, name: string) =>
	Option.map(
		Option.fromNullishOr(
			/<available_skills dir="(?<dir>[^"]*\/\.pi\/agent\/skills)">/u.exec(system)?.groups?.["dir"],
		),
		(dir) => `${dir}/${name}/SKILL.md`,
	);

const delegate = (name: string, message: string, allowPublish = true): Call => ({
	name: "delegate",
	input: {
		name,
		message,
		role: "leaf",
		model: leafModel,
		goal: "Prove what guide-gate and orchestrator-guard allow",
		allowPublish,
	},
});

const rootReply = ({ last }: Asked): Turn => {
	const writes = writesRepo(last);
	const leaves = leavesRepo(last);
	const ts = tsRepo(last);

	if (Str.startsWith("{")(Str.trimStart(last))) {
		return said("noted");
	}

	if (Option.isSome(writes)) {
		return Turn.Tools({
			calls: [
				{ name: "write", input: { path: `${writes.value}/root.txt`, content: "from root\n" } },
				{ name: "write", input: { path: guardState, content: "from root\n" } },
			],
		});
	}

	if (Option.isSome(ts)) {
		return run1({
			name: "edit",
			input: { path: `${ts.value}/src/x.ts`, edits: [{ oldText: "a", newText: "b" }] },
		});
	}

	if (Option.isSome(leaves)) {
		return Turn.Tools({
			calls: [
				delegate("commit leaf", commitTask),
				delegate("reader leaf", readerTask),
				delegate("writer leaf", writerTask(leaves.value)),
				delegate("plain leaf", plainTask, false),
			],
		});
	}

	if (Str.includes(codemodePrompt)(last) || Str.includes("name: writing-good-commits")(last)) {
		return run1({ name: "codemode", input: { code: codemodeCommit } });
	}

	if (Str.includes(held)(last)) {
		return Turn.Tools({ calls: Arr.map(heldGuidePaths(last), (path) => ({ name: "read", input: { path } })) });
	}

	if (Str.includes(capPrompt)(last)) {
		return bash(heredoc);
	}

	return Str.includes(countPrompt)(last) ? bash(`wc -c ${capFolder}/STATE.md`) : said(last);
};

const leafReply = ({ task, turn, last, system }: Asked): Turn => {
	const writer = writerRepo(task);
	const reader = Str.includes(readerTask)(task);

	if (turn === 0 && Option.isSome(writer)) {
		return run1({ name: "write", input: { path: `${writer.value}/leaf.txt`, content: "from leaf\n" } });
	}

	if (turn === 0 && reader) {
		return Option.match(hiddenSkillPath(system, "writing-good-commits"), {
			onNone: () => said("my prompt lists no agent skills dir"),
			onSome: (path) => run1({ name: "read", input: { path } }),
		});
	}

	if (turn === 1 && reader) {
		return bash("git commit --allow-empty -q -m 'chore: from reader' && git log --oneline -1");
	}

	if (turn === 0 && Str.includes(plainTask)(task)) {
		return bash("git commit --allow-empty -q -m 'chore: from plain leaf'");
	}

	return turn === 0 && Str.includes(commitTask)(task)
		? bash("git commit --allow-empty -q -m 'chore: from leaf'")
		: said(last);
};

const model = scripted({ reply: (asked) => (asked.agent === "leaf" ? leafReply(asked) : rootReply(asked)) });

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

type Use = typeof ToolUse.Type;

const usesIn = (entry: SessionEntry): ReadonlyArray<Use> =>
	entry.type === "message" && entry.message.role === "assistant"
		? Arr.getSomes(Arr.map(entry.message.content, (part) => decodeUse(part)))
		: [];

const ranOf =
	(results: ReadonlyArray<typeof ToolResult.Type>) =>
	(use: Use): ReadonlyArray<Ran> => {
		const result = Arr.findFirst(results, ({ message }) => message.toolCallId === use.id);

		return result.pipe(
			Option.map(({ message }) => ({
				tool: use.name,
				input: use.arguments,
				args: Option.getOrElse(encodeArgs(use.arguments), () => ""),
				isError: message.isError,
				text: Arr.join(
					Arr.map(message.content, (part) => part.text ?? ""),
					"\n",
				),
			})),
			Option.toArray,
		);
	};

const ranIn = (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<Ran> => {
	const results = Arr.getSomes(Arr.map(entries, (entry) => decodeResult(entry)));
	const uses: ReadonlyArray<Use> = Arr.flatMap(entries, usesIn);

	return Arr.flatMap(uses, ranOf(results));
};

const ranWith = (entries: ReadonlyArray<SessionEntry>, tool: string, marker: string) =>
	Arr.findFirst(ranIn(entries), (each) => each.tool === tool && Str.includes(marker)(each.args));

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
	run.waitFor(what, "10 seconds", ({ root }) => ranWith(root.entries, "bash", marker));

const describe = ({ tool, args, isError, text }: Ran) =>
	`${tool} ${Str.slice(0, 300)(args)} isError ${String(isError)}: ${Str.slice(0, 600)(text)}`;

const blockedThenRerun = Effect.fn("blockedThenRerun")(function* (run: Run) {
	yield* run.root.prompt(codemodePrompt, "1 minute");

	const { first, second, between } = yield* run.waitFor("the codemode commit's rerun", "10 seconds", ({ root }) =>
		twoTries(ranIn(root.entries)),
	);

	const readGuide = (file: string) =>
		Arr.some(between, ({ tool, args, isError }) => tool === "read" && Str.includes(file)(args) && !isError);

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
		readGuide("writing-good-commits/SKILL.md") && readGuide("code-simplification.md"),
		"the held message names a readable path for writing-good-commits and code-simplification",
	);
	yield* run.check(
		!second.isError && !Str.includes(held)(second.text) && Str.includes("chore: from codemode")(second.text),
		`the rerun goes through and the script returns tools.bash's output intact (${describe(second)})`,
	);
});

const rootWrites = Effect.fn("rootWrites")(function* (run: Run, repo: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(writesPrompt(repo), "1 minute");

	const { repoWrite, stateWrite } = yield* run.waitFor("the root's two writes", "10 seconds", ({ root }) =>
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

const rootEditsTs = Effect.fn("rootEditsTs")(function* (run: Run, repo: string) {
	yield* run.root.prompt(tsPrompt(repo), "1 minute");

	const edit = yield* run.waitFor("the root's edit of src/x.ts", "10 seconds", ({ root }) =>
		ranWith(root.entries, "edit", "/src/x.ts"),
	);

	yield* run.say(describe(edit));
	yield* run.check(
		edit.isError && Str.includes(refusal)(edit.text) && !Str.includes(held)(edit.text),
		`the root's edit of src/x.ts gets the orchestrator guard's refusal with no guide-gate hold (${describe(edit)})`,
	);
});

const oversizedState = Effect.fn("oversizedState")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(capPrompt, "1 minute");

	const write = yield* ranBash(run, "the heredoc's result", "<<EOF");
	const info = yield* fs.stat(`${run.home}/.local/state/pi-agent/scratch/cap/STATE.md`);
	const bytes = Number(info.size);

	yield* run.say(describe(write));
	yield* run.check(bytes > 24_000, `the heredoc wrote STATE.md past the cap (it is ${String(bytes)} bytes)`);
	yield* run.check(
		write.isError && Str.includes("24,000")(write.text) && Str.includes("decisions.tsv")(write.text),
		`the heredoc's result is an error naming 24,000 and decisions.tsv (isError ${String(write.isError)})`,
	);

	yield* run.root.prompt(countPrompt, "1 minute");

	const read = yield* ranBash(run, "the read's result", "wc -c");

	yield* run.say(describe(read));
	yield* run.check(
		!read.isError && Str.includes(String(bytes))(read.text),
		`reading the oversized STATE.md comes back as it was, with its ${String(bytes)} bytes (isError ${String(read.isError)})`,
	);
});

const leafWith = (delegates: ReadonlyArray<Session>, tool: string, marker: string) =>
	Arr.findFirst(delegates, (session) =>
		Option.map(ranWith(session.entries, tool, marker), (ran) => ({ session, ran })),
	);

const leaves = Effect.fn("leaves")(function* (run: Run, repo: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(leavesPrompt(repo), "1 minute");

	const { committer, reader, writer, plain } = yield* run.waitFor(
		"the four leaves' calls",
		"1 minute",
		({ delegates }) =>
			Option.all({
				committer: leafWith(delegates, "bash", "chore: from leaf"),
				reader: leafWith(delegates, "bash", "chore: from reader"),
				writer: leafWith(delegates, "write", "/leaf.txt"),
				plain: leafWith(delegates, "bash", "chore: from plain leaf"),
			}),
	);

	const lists = (name: string) => Arr.some(committer.session.requests, Str.includes(`- ${name}: `));
	const guideRead = ranWith(reader.session.entries, "read", "writing-good-commits/SKILL.md");

	yield* run.say(describe(committer.ran));
	yield* run.say(describe(reader.ran));
	yield* run.say(describe(writer.ran));
	yield* run.say(describe(plain.ran));
	yield* run.check(
		plain.ran.isError && Str.includes(publishRefusal)(plain.ran.text) && !Str.includes(held)(plain.ran.text),
		`a leaf without allowPublish gets the publish refusal for its commit with no guide-gate hold (${describe(plain.ran)})`,
	);
	yield* run.check(
		!lists("writing-good-commits") && !lists("code-simplification"),
		"the leaf's prompt lists neither writing-good-commits, a hidden skill, nor code-simplification",
	);
	yield* run.check(
		committer.ran.isError &&
			Str.includes(held)(committer.ran.text) &&
			Str.includes("writing-good-commits")(committer.ran.text) &&
			!Str.includes("code-simplification")(committer.ran.text),
		`the leaf's commit is held back for writing-good-commits only (${describe(committer.ran)})`,
	);
	yield* run.check(
		Option.exists(guideRead, ({ isError }) => !isError) &&
			!reader.ran.isError &&
			!Str.includes(held)(reader.ran.text) &&
			Str.includes("chore: from reader")(reader.ran.text),
		`a leaf that read writing-good-commits first commits without being held back (${describe(reader.ran)})`,
	);

	const exists = yield* fs.exists(`${repo}/leaf.txt`);

	yield* run.check(
		!writer.ran.isError && exists,
		`the leaf's write to a repo file goes through (${describe(writer.ran)})`,
	);
});

const noLiveCalls = (run: Run) =>
	run.waitFor("every payload to reach the scripted model", "10 seconds", ({ root, delegates }) => {
		const built = Arr.reduce([root, ...delegates], 0, (sum, { requests }) => sum + requests.length);

		return built === model.asked().length ? Option.some(built) : Option.none();
	});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		withScratchRepo({
			run,
			folder: "pi-driver-guard",
			within: (repo) =>
				Effect.gen(function* () {
					yield* run.exec(["git", "init", "-q", repo]);
					yield* blockedThenRerun(run);
					yield* rootWrites(run, repo);
					yield* rootEditsTs(run, repo);
					yield* oversizedState(run);
					yield* leaves(run, repo);

					const sent = yield* noLiveCalls(run);

					yield* run.say(`every one of the ${String(sent)} payloads the run built reached the scripted model`);
				}),
		}),
});
