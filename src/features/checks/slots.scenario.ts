import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Asked, type Call, type Run, scenario, scripted, Turn } from "#devtools/driver/index.ts";
import { entryKind } from "#src/features/owned-work/index.ts";

const model = "ultra-a/claude-fable-5-2";

const makefile = Arr.join(
	["test:", '\t@echo run >> "$(HOME)/runs"; echo tests ok', "test-slow:", "\t@sleep 0.5; echo slow ok", ""],
	"\n",
);

const slots = 2;

const concurrent = "for i in 1 2 3 4; do make test-slow & done; wait";

const probe = "command -v pr-wait gh";

const receiptWatch = "receipt watch";

const pathWatch = "path watch";

const bash = (command: string): Call => ({ name: "bash", input: { command } });

const codemode: Call = {
	name: "codemode",
	input: { code: `const ran = await tools.bash({ command: "${probe}" });\nreturn ran.output;` },
};

const leafCalls: ReadonlyArray<Call> = [bash("make test"), bash(probe), codemode];

const rootCalls: ReadonlyArray<Call> = [
	bash("make test"),
	bash("make test"),
	bash(concurrent),
	bash(probe),
	codemode,
	{ name: "watch", input: { name: receiptWatch, command: "make test" } },
	{ name: "watch", input: { name: pathWatch, command: probe } },
	{
		name: "delegate",
		input: {
			name: "slots leaf",
			role: "leaf",
			model,
			goal: "Prove check receipts and harness bins in a leaf",
			message: `Run \`make test\` with the bash tool, run \`${probe}\` with the bash tool, then run a codemode script that returns the output of tools.bash for \`${probe}\`, and reply with all three outputs.`,
		},
	},
];

const played = (calls: ReadonlyArray<Call>, { turn, last }: Asked) =>
	Option.match(Arr.get(calls, turn), {
		onNone: () => Turn.Text({ text: last }),
		onSome: (call) => Turn.Tools({ calls: [call] }),
	});

const script = scripted({ reply: (asked) => played(asked.agent === "leaf" ? leafCalls : rootCalls, asked) });

const Text = Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) });

const ToolMessage = Schema.Struct({
	role: Schema.Literal("toolResult"),
	toolName: Schema.String,
	content: Schema.Array(Text),
});

const ToolResult = Schema.Struct({ type: Schema.Literal("message"), message: ToolMessage });

const Outcome = Schema.Struct({ status: Schema.String, tail: Schema.optionalKey(Schema.String) });

const Wake = Schema.Struct({
	type: Schema.Literal("custom_message"),
	customType: Schema.Literal(entryKind),
	details: Schema.Struct({ kind: Schema.String, name: Schema.String, outcome: Outcome }),
});

const decodeToolResult = Schema.decodeUnknownOption(ToolResult);

const decodeWake = Schema.decodeUnknownOption(Wake);

const textOf = ({ content }: typeof ToolMessage.Type) =>
	Arr.join(
		Arr.map(content, (part) => part.text ?? ""),
		"\n",
	);

const outputsOf = (entries: ReadonlyArray<SessionEntry>, tool: string) => {
	const results = Arr.getSomes(Arr.map(entries, (entry) => decodeToolResult(entry)));

	return Arr.map(
		Arr.filter(results, ({ message }) => message.toolName === tool),
		({ message }) => textOf(message),
	);
};

const probesOf = (entries: ReadonlyArray<SessionEntry>, tool: string) =>
	Arr.filter(outputsOf(entries, tool), Str.includes("pr-wait"));

const wakeOf = (entries: ReadonlyArray<SessionEntry>, kind: string) =>
	Arr.findFirst(entries, (entry) => Option.filter(decodeWake(entry), ({ details }) => details.kind === kind));

const watchNamed = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.findFirst(entries, (entry) =>
		Option.filter(decodeWake(entry), ({ details }) => details.kind === "watch" && details.name === name),
	);

const tailOf = (wake: typeof Wake.Type) => wake.details.outcome.tail ?? "";

interface Printed {
	readonly output: string;
	readonly includes: string;
	readonly claim: string;
}

const printed = (run: Run, { output, includes, claim }: Printed) =>
	run.check(Str.includes(includes)(output), `${claim} (it printed: ${Str.slice(-600)(output)})`);

const resolvesToBin = (run: Run, shell: string, outputs: ReadonlyArray<string>) => {
	const bin = `${run.home}/.pi/agent/bin`;
	const found = Arr.some(outputs, (text) => Str.includes(`${bin}/pr-wait`)(text) && Str.includes(`${bin}/gh`)(text));
	const shown = Arr.isReadonlyArrayNonEmpty(outputs) ? Arr.join(outputs, " | ") : "nothing";

	return run.check(found, `${shell}: pr-wait and gh resolve to ${bin} (it printed ${shown})`);
};

const seeded = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const { output } = yield* run.exec(["pwd"]);

		yield* run.exec(["git", "init", "-q"]);
		yield* fs.writeFileString(`${Str.trim(output)}/Makefile`, makefile);
	});

const settled = (run: Run) =>
	run.waitFor("both watches' and the leaf's wakes", "1 minute", (found) =>
		Option.all({
			root: Option.some(found.root),
			receipt: watchNamed(found.root.entries, receiptWatch),
			path: watchNamed(found.root.entries, pathWatch),
			done: wakeOf(found.root.entries, "delegate"),
			leaf: Arr.head(found.delegates),
		}),
	);

interface Seen {
	readonly first: string;
	readonly second: string;
	readonly together: string;
	readonly watched: string;
	readonly leafRun: string;
	readonly runs: number;
}

const judged = (run: Run, seen: Seen) =>
	Effect.gen(function* () {
		yield* run.say({ ...seen });
		yield* printed(run, {
			output: seen.first,
			includes: "check: receipt",
			claim: "the first `make test` ran and recorded a receipt",
		});
		yield* printed(run, {
			output: seen.second,
			includes: "tests ok\ncheck: receipt",
			claim: "the second printed the first one's output and receipt",
		});
		yield* run.check(seen.runs === 1, `make test ran once (it ran ${String(seen.runs)} times)`);
		yield* printed(run, {
			output: seen.together,
			includes: "check: queued",
			claim: `a check past the ${String(slots)} slots queued`,
		});
		yield* printed(run, {
			output: seen.together,
			includes: "got a place after",
			claim: "the queued check ran once a slot freed",
		});
		yield* printed(run, {
			output: seen.watched,
			includes: "did not run again",
			claim: "the watch's `make test` printed the receipt",
		});
		yield* printed(run, {
			output: seen.leafRun,
			includes: "did not run again",
			claim: "the leaf's `make test` printed the receipt",
		});
	});

scenario({
	env: process.env,
	model,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	rootEnv: { PI_CHECK_SLOTS: String(slots) },
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* seeded(run);
			yield* run.root.prompt("Prove check receipts, check slots and the harness bins on PATH.", "1 minute");

			const { root, receipt, path, leaf } = yield* settled(run);
			const [first = "", second = "", together = ""] = outputsOf(root.entries, "bash");
			const runs = yield* fs.readFileString(`${run.home}/runs`);

			yield* judged(run, {
				first,
				second,
				together,
				watched: tailOf(receipt),
				leafRun: Arr.join(outputsOf(leaf.entries, "bash"), "\n"),
				runs: Str.split(Str.trim(runs), "\n").length,
			});
			yield* resolvesToBin(run, "the root's bash", probesOf(root.entries, "bash"));
			yield* resolvesToBin(run, "the root's codemode bash", probesOf(root.entries, "codemode"));
			yield* resolvesToBin(run, "the root's watch", [tailOf(path)]);
			yield* resolvesToBin(run, "the leaf's bash", probesOf(leaf.entries, "bash"));
			yield* resolvesToBin(run, "the leaf's codemode bash", probesOf(leaf.entries, "codemode"));
		}),
});
