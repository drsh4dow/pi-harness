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
	TextPart,
	Turn,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";

const model = "ultra-a/claude-fable-5-2";

const makefile = Arr.join(
	[
		"test:",
		'\t@echo run >> "$(HOME)/runs"; echo tests ok',
		"test-slow:",
		"\t@sleep 0.5; echo slow ok",
		"test-priority:",
		"\t@echo before=$(BEFORE) during=$$(nice)",
		"",
	],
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

const rootTask = "Prove check receipts, check slots and the harness bins on PATH.";

const workerTask = `Run make test, check the priority of make test-priority in bash and watch, then run ${probe} in bash and codemode.`;

const priority = 'before=$(nice); make test-priority BEFORE="$before"';

const priorityWatch = "priority watch";

const workerCalls: ReadonlyArray<Call> = [
	bash("make test"),
	bash(priority),
	{ name: "watch", input: { name: priorityWatch, command: `${priority} VIA=watch` } },
	bash(probe),
	codemode,
];

const rootCalls: ReadonlyArray<Call> = [
	bash("make test"),
	bash("make test"),
	bash(concurrent),
	bash('cd "$HOME/no-receipts" && make test && make test'),
	bash(probe),
	codemode,
	{ name: "watch", input: { name: receiptWatch, command: "make test" } },
	{ name: "watch", input: { name: pathWatch, command: probe } },
	{
		name: "delegate",
		input: { name: "slots worker", model, message: workerTask },
	},
];

const played = (calls: ReadonlyArray<Call>, { turn, last }: Asked) =>
	Option.match(Arr.get(calls, turn), {
		onNone: () => Turn.Text({ text: last }),
		onSome: (call) => Turn.Tools({ calls: [call] }),
	});

const script = scripted({ reply: (asked) => played(asked.task === rootTask ? rootCalls : workerCalls, asked) });

const ToolMessage = Schema.Struct({
	role: Schema.Literal("toolResult"),
	toolName: Schema.String,
	content: Schema.Array(TextPart),
});

const ToolResult = Schema.Struct({ type: Schema.Literal("message"), message: ToolMessage });

const Outcome = Schema.Struct({ status: Schema.String, tail: Schema.optionalKey(Schema.String) });

const Details = Schema.Struct({ kind: Schema.String, name: Schema.String, outcome: Outcome });

const decodeToolResult = Schema.decodeUnknownOption(ToolResult);

const wakesIn = wakesWith(Details);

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
	Arr.findFirst(wakesIn(entries), ({ details }) => details.kind === kind);

const watchNamed = (entries: ReadonlyArray<SessionEntry>, name: string) =>
	Arr.findFirst(wakesIn(entries), ({ details }) => details.kind === "watch" && details.name === name);

const tailOf = (details: typeof Details.Type) => details.outcome.tail ?? "";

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

		const optedOut = `${run.home}/no-receipts`;

		yield* run.exec(["git", "init", "-q", optedOut]);
		yield* fs.writeFileString(`${optedOut}/package.json`, '{"checkReceipts":false}');
		yield* fs.writeFileString(`${optedOut}/Makefile`, 'test:\n\t@echo run >> "$(HOME)/fresh"\n');
	});

const settled = (run: Run) =>
	run.waitFor("the watches' and the worker's wakes", "1 minute", (found) =>
		Option.all({
			root: Option.some(found.root),
			receipt: watchNamed(found.root.entries, receiptWatch),
			path: watchNamed(found.root.entries, pathWatch),
			done: wakeOf(found.root.entries, "delegate"),
			worker: Arr.head(found.delegates),
			priorityResult: Option.flatMap(Arr.head(found.delegates), ({ entries }) => watchNamed(entries, priorityWatch)),
		}),
	);

interface Seen {
	readonly first: string;
	readonly second: string;
	readonly together: string;
	readonly watched: string;
	readonly workerRun: string;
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
			output: seen.workerRun,
			includes: "did not run again",
			claim: "the worker's `make test` printed the receipt",
		});
	});

const lowerPriority = (run: Run, tool: string, output: string) => {
	const match = /before=(?<before>-?\d+) during=(?<during>-?\d+)/u.exec(output)?.groups;

	return run.check(
		match !== undefined && Number(match["during"]) === Math.min(19, Number(match["before"]) + 10),
		`the worker's ${tool} ran make 10 steps nicer than the shell (it printed ${output})`,
	);
};

scenario({
	env: process.env,
	model,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	rootEnv: { PI_CHECK_SLOTS: String(slots) },
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* seeded(run);
			yield* run.root.prompt(rootTask, "1 minute");

			const { root, receipt, path, worker, priorityResult } = yield* settled(run);
			const [first = "", second = "", together = ""] = outputsOf(root.entries, "bash");
			const runs = yield* fs.readFileString(`${run.home}/runs`);
			const workerRuns = outputsOf(worker.entries, "bash");
			const fresh = yield* fs.readFileString(`${run.home}/fresh`);

			yield* run.check(fresh === "run\nrun\n", "both make tests ran in the repo that opted out of receipts");

			yield* judged(run, {
				first,
				second,
				together,
				watched: tailOf(receipt.details),
				workerRun: workerRuns[0] ?? "",
				runs: Str.split(Str.trim(runs), "\n").length,
			});
			yield* resolvesToBin(run, "the root's bash", probesOf(root.entries, "bash"));
			yield* resolvesToBin(run, "the root's codemode bash", probesOf(root.entries, "codemode"));
			yield* resolvesToBin(run, "the root's watch", [tailOf(path.details)]);
			yield* resolvesToBin(run, "the worker's bash", probesOf(worker.entries, "bash"));
			yield* resolvesToBin(run, "the worker's codemode bash", probesOf(worker.entries, "codemode"));
			yield* lowerPriority(run, "bash", workerRuns[1] ?? "");
			yield* lowerPriority(run, "watch", tailOf(priorityResult.details));
		}),
});
