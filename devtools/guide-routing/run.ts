import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";

import type { UsageError } from "#devtools/harness/index.ts";
import { aliases } from "#src/features/owned-work/index.ts";
import { cases, questions } from "./args.ts";
import {
	type Capture,
	type Case,
	type Finding,
	type Options,
	type Row,
	type Run,
	type Task,
	begin,
	fail,
} from "./contract.ts";
import { evidence } from "./evidence.ts";
import { guidesIn, observe, routing } from "./observe/index.ts";
import { pairs } from "./pairs/index.ts";
import { credentials, launch, trial } from "./world/index.ts";

const interrupted = (message: string): Finding => ({ kind: "interrupted", message });

const turnResult = (
	{ model, provider: selected, abort }: Pick<Options, "model" | "abort"> & { readonly provider: string },
	capture: Capture,
	message: Row,
) => {
	const { code, events, stderr } = capture;
	const stop = message["stopReason"] ?? "missing";
	const requests = capture.requests.length;
	const provider = message["provider"] ?? "";
	const actual = message["model"] ?? "";

	const turn = {
		exit: code,
		stop,
		provider,
		model: actual,
		requests,
		retries: Arr.filter(events, (event) => event["type"] === "auto_retry_start").length,
		isolated_bus_warning: Str.includes("systemd-run --user failed")(stderr),
	};

	const expected = aliases[model];

	if (code !== 0 || stop !== (abort === true ? "aborted" : "stop")) {
		const error = message["errorMessage"];

		const reason =
			/401|403|429|5\d\d\b|quota|authentication|sign in|login|no api key|timeout|network|overloaded/iu.exec(
				Predicate.isString(error) ? error + stderr : stderr,
			)?.[0] ?? "unknown";

		return { turn, problems: [interrupted(`Pi did not finish: ${reason}`)] };
	}

	if (actual !== expected.id || provider !== selected) {
		return { turn, problems: [fail("unexpected provider or model")] };
	}

	if ((abort === true && requests !== 1) || (model !== "neon" && requests === 0)) {
		return { turn, problems: [fail("unexpected recorder request count")] };
	}

	return { turn, problems: [] };
};

interface Conversation {
	readonly options: Options;
	readonly scenario: Case;
	readonly prompts: ReadonlyArray<string>;
	readonly turns: Array<Row>;
}

export const converse = Effect.fn("converse")(function* (
	run: Run,
	{ options, scenario, prompts, turns }: Conversation,
	send: typeof launch,
) {
	const { slot, model, setup, abort = false } = options;
	const check = !abort && model !== "neon" && options.prompts === undefined;
	const persistent = options.persistent === true || prompts.length > 1;
	const findings: Array<Finding> = [];

	if (setup !== undefined) {
		yield* setup(run);
	}

	const guides = yield* guidesIn(run);

	for (const [index, prompt] of prompts.entries()) {
		const turn = index + 1;
		const capture = yield* send(run, { prompt, timeout: scenario.timeout ?? 120, persistent, abort });
		run.starts += Arr.filter(capture.events, (event) => event["type"] === "tool_execution_start").length;
		run.requests.push(...capture.requests);

		if (index === 0) {
			run.discovery = capture.discovery;
		}

		run.sessions = capture.sessions;
		const message = observe(run, { events: capture.events, guides, turn });
		const result = turnResult({ model, abort, provider: run.provider }, capture, message);
		turns.push(result.turn);
		findings.push(...result.problems);

		if (findings.length === 0 && check && scenario.advance !== undefined) {
			const advanced = yield* scenario.advance(run, turn);
			findings.push(...advanced);
		}

		if (findings.length > 0 || abort) {
			break;
		}
	}

	if (check) {
		const reads = yield* routing(run, { slot, scenario, pairs });
		findings.push(...reads);

		if (scenario.check !== undefined) {
			const outcomes = yield* scenario.check(run);
			findings.push(...outcomes);
		}
	}

	if (options.inspect !== undefined) {
		const inspection = yield* options.inspect(run);
		findings.push(...inspection);
	}

	return findings;
});

export const execute = (options: Options): Task<ReadonlyArray<Finding>> =>
	Effect.gen(function* () {
		const { model, slot, out, abort = false, worker = false } = options;
		const scenario = cases.get(slot);

		if (scenario === undefined) {
			return [fail("unknown scenario")];
		}

		const prompts = yield* questions({ ...scenario, prompts: options.prompts ?? scenario.prompts });
		const fs = yield* FileSystem.FileSystem;
		yield* fs.makeDirectory(out, { recursive: true, mode: 0o700 });
		const project = yield* trial({ model, files: scenario.files, out, abort, worker });
		const run = begin(project);
		const before = yield* credentials(run);
		const record: Conversation = { options, scenario, prompts, turns: [] };

		const findings = yield* converse(run, record, launch).pipe(
			Effect.catch((error) =>
				Effect.succeed([
					interrupted(Predicate.isTagged(error, "TimeoutError") ? "turn timed out" : "trial could not complete"),
				]),
			),
		);

		const after = yield* credentials(run);

		return yield* evidence(run, { ...record, findings, secrets: Arr.dedupe([...before, ...after]) });
	}).pipe(
		Effect.scoped,
		Effect.catchTag("UsageError", (error: UsageError) => Effect.succeed([interrupted(error.message)])),
		Effect.orElseSucceed(() => [interrupted("trial setup or evidence unavailable")]),
	);
