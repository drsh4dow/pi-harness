import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Call, type Finding, type Trial, fail } from "#devtools/guide-routing/contract.ts";
import { UsageError } from "#devtools/harness/index.ts";
import { HookInput, geminiDirOf, withoutLineNumbers } from "#src/client/agy/index.ts";
import type { ContextLabel } from "#src/features/loaded/index.ts";
import { linesOf } from "#src/primitives/text.ts";

const hook = `#!/bin/sh
set -eu
frame=$(mktemp "$HOME/frames/call.XXXXXXXX")
tee "$frame" | "$HOME/.pi/agent/bin/original-hook"
`;

const privatePath = Effect.fn("privatePath")(function* (home: string, file: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;

	if (!Str.startsWith(`${home}/`)(file) || path.resolve(file) !== file || (yield* fs.realPath(file)) !== file) {
		return yield* UsageError.make({ message: "ACP path outside isolated home" });
	}

	return file;
});

export const configure = Effect.fn("configure")(function* ({ home, env }: Trial) {
	const fs = yield* FileSystem.FileSystem;
	const cache = env["XDG_CACHE_HOME"];
	const runtime = env["XDG_RUNTIME_DIR"];
	const callerHome = yield* Config.option(Config.String("HOME"));
	const callerRuntime = yield* Config.option(Config.String("XDG_RUNTIME_DIR"));

	if (
		env["HOME"] !== home ||
		Option.contains(callerHome, home) ||
		cache === undefined ||
		runtime === undefined ||
		Option.contains(callerRuntime, runtime)
	) {
		return yield* UsageError.make({ message: "expected a private HOME, cache and runtime for ACP" });
	}

	const bin = `${home}/.pi/agent/bin`;
	yield* privatePath(home, cache);
	yield* privatePath(home, runtime);
	const core = `${runtime}/herdr-core`;

	if (yield* fs.exists(core)) {
		yield* privatePath(home, core);
	}

	yield* privatePath(home, `${bin}/agy-hook`);
	const config = `${geminiDirOf(cache)}/config`;
	yield* fs.makeDirectory(`${cache}/pi-agent`, { mode: 0o700 });
	yield* fs.makeDirectory(config, { recursive: true, mode: 0o700 });
	yield* fs.writeFileString(`${config}/config.json`, '{"plugins":{"pi-harness":{"enabled":true}}}\n', { mode: 0o600 });
	yield* fs.writeFileString(`${config}/mcp_config.json`, '{"mcpServers":{}}\n', { mode: 0o600 });
	yield* fs.makeDirectory(`${home}/frames`, { mode: 0o700 });
	yield* fs.rename(`${bin}/agy-hook`, `${bin}/original-hook`);
	yield* fs.writeFileString(`${bin}/agy-hook`, hook, { mode: 0o700 });

	return runtime;
});

const { cases } = Schema.Union(HookInput.members).pipe(Schema.toTaggedUnion("hookEventName"));
const Completion = Schema.Struct({ ...cases.PostToolUse.fields, stepIdx: Schema.Int });
const Frame = Schema.Union([cases.SessionStart, cases.PreToolUse, Completion]);
const frame = Schema.decodeEffect(Schema.fromJsonString(Frame));
const Tool = Schema.Struct({ name: Schema.String, args: Schema.JsonObject });

const Row = Schema.Struct({
	type: Schema.String,
	content: Schema.optionalKey(Schema.String),
	step_index: Schema.optionalKey(Schema.Int),
	tool_calls: Tool.pipe(Schema.Array, Schema.optionalKey),
});

const row = Schema.decodeEffect(Schema.fromJsonString(Row));

type Post = typeof Completion.Type;

const target = ({ name, args }: typeof Tool.Type) => {
	if (name === "read_file") {
		return { name: "read", args: { path: args["Path"] ?? "" }, key: "Path" };
	}

	if (name === "run_command") {
		return { name: "bash", args: { command: args["CommandLine"] ?? "" }, key: "CommandLine" };
	}

	return { name, args, key: undefined };
};

const pair = (item: typeof Tool.Type, pending: Set<Post>, [step, next]: readonly [number, number]): Call => {
	const { name, args, key } = target(item);
	const call: Call = { name, args, id: "", turn: 1, nested: false, paired: false, error: true, result: "", reads: [] };

	if (key === undefined || !Predicate.isString(item.args[key])) {
		return call;
	}

	const matched = Arr.findFirst(
		pending,
		(post) =>
			post.stepIdx > step &&
			post.stepIdx < next &&
			post.toolCall.name === item.name &&
			post.toolCall.args[key] === item.args[key],
	);

	if (Option.isNone(matched)) {
		return call;
	}

	const post = matched.value;
	pending.delete(post);
	const result = post.result ?? "";

	const error =
		Str.isNonEmpty(post.error ?? "") || (name === "bash" && !Str.startsWith("Command exited with code 0.")(result));

	return { ...call, id: post.toolCall.id, paired: true, error, result: withoutLineNumbers(result) };
};

const planned = (rows: ReadonlyArray<typeof Row.Type>, posts: ReadonlyArray<Post>) => {
	const afterUser = Arr.dropWhile(rows, (step) => step.type !== "USER_INPUT");
	const answers = Arr.filter(afterUser, (step) => step.type === "PLANNER_RESPONSE");
	const pending = new Set(Arr.sortWith(posts, (post) => post.stepIdx, Order.Number));

	const calls = Arr.flatMap(answers, (answer, index) => {
		const step = answer.step_index ?? Infinity;
		const next = answers[index + 1]?.step_index ?? Infinity;

		return Arr.map(answer.tool_calls ?? [], (item) => pair(item, pending, [step, next]));
	});

	const failures: Array<Finding> = [];

	if (answers.length === 0) {
		failures.push(fail("missing ACP planner response"));
	}

	if (pending.size > 0) {
		failures.push(fail("unmatched ACP PostToolUse"));
	}

	if (Arr.some(calls, (call) => (call.name === "read" || call.name === "bash") && !call.paired)) {
		failures.push(fail("missing ACP PostToolUse"));
	}

	const firstRequest = Arr.takeWhile(rows, (step) => step.type !== "PLANNER_RESPONSE");

	const head = Arr.join(
		Arr.flatMap(firstRequest, (step) => (step.type === "SYSTEM_MESSAGE" ? [step.content ?? ""] : [])),
		"\n",
	);

	if (!Str.includes("<skills>")(head)) {
		failures.push(fail("no injected ACP skills"));
	}

	return { head, calls, failures };
};

export const conversation = Effect.fn("conversation")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* privatePath(home, `${home}/frames`);
	const names = yield* fs.readDirectory(dir);

	const frames = yield* Effect.forEach(Arr.filter(names, Str.startsWith("call.")), (name) =>
		Effect.gen(function* () {
			const file = yield* privatePath(home, `${dir}/${name}`);
			const raw = yield* fs.readFileString(file);

			return yield* frame(raw);
		}),
	);

	const starts = Arr.filter(frames, (entry) => entry.hookEventName === "SessionStart");
	const [start] = starts;

	if (start === undefined || starts.length !== 1) {
		return yield* UsageError.make({ message: `expected one ACP SessionStart, found ${String(starts.length)}` });
	}

	const transcript = yield* privatePath(home, path.join(path.dirname(start.transcriptPath), "transcript_full.jsonl"));
	const text = yield* fs.readFileString(transcript);
	const rows = yield* Effect.forEach(linesOf(text), (line) => row(line));

	const posts = Arr.filter(
		frames,
		(entry): entry is Post => entry.hookEventName === "PostToolUse" && entry.conversationId === start.conversationId,
	);

	return planned(rows, posts);
});

export const checkLabels = ({
	slot,
	labels,
	calls,
}: {
	readonly slot: string;
	readonly labels: ReadonlyArray<ContextLabel>;
	readonly calls: ReadonlyArray<Call>;
}) => {
	const loaded = Arr.flatMap(labels, (label) => label.loaded);
	const failures: Array<Finding> = [];

	if (slot === "A1" && !Arr.some(loaded, (item) => item.kind === "skill" && item.name === "writing-for-agents")) {
		failures.push(fail("pi.context did not record writing-for-agents"));
	}

	if (slot === "F2" && loaded.length > 0) {
		failures.push(fail("pi.context recorded guides on F2"));
	}

	if (labels.length === 0 && Arr.some(calls, (call) => call.paired && !call.error)) {
		failures.push(fail("successful reader call but no pi.context update"));
	}

	return failures;
};
