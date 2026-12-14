import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { linesOf, shellWord } from "#src/primitives/text.ts";

export interface FakeClients {
	readonly dir: string;
	readonly stateDir: string;
}

interface FakePr {
	readonly repo: string;
	readonly number: number;
	readonly base: string;
	readonly head: string;
}

type Check =
	| { readonly __typename: "CheckRun"; readonly status: string; readonly conclusion: string }
	| { readonly __typename: "StatusContext"; readonly state: string };

interface PrViewJson {
	readonly url: string;
	readonly headRefOid: string;
	readonly baseRefName: string;
	readonly state: "OPEN" | "CLOSED" | "MERGED";
	readonly reviewDecision: "" | "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED";
	readonly reviews: ReadonlyArray<{ readonly author: { readonly login: string }; readonly state: string }>;
	readonly statusCheckRollup: ReadonlyArray<Check>;
}

type FakePrView =
	| { readonly kind: "view"; readonly json: PrViewJson }
	| { readonly kind: "failed"; readonly exitCode: number; readonly stderr: string };

const checkRun = (status: string, conclusion: string): Check => ({ __typename: "CheckRun", status, conclusion });

const viewOf = (pr: FakePr, readiness: Partial<PrViewJson>): FakePrView => ({
	kind: "view",
	json: {
		url: `https://github.com/${pr.repo}/pull/${String(pr.number)}`,
		headRefOid: pr.head,
		baseRefName: pr.base,
		state: "OPEN",
		reviewDecision: "",
		reviews: [],
		statusCheckRollup: [checkRun("COMPLETED", "SUCCESS")],
		...readiness,
	},
});

export const FakePrViewSpec = {
	open: (pr: FakePr) => viewOf(pr, {}),
	approved: (pr: FakePr) => viewOf(pr, { reviewDecision: "APPROVED" }),
	noChecks: (pr: FakePr) => viewOf(pr, { statusCheckRollup: [] }),
	closed: (pr: FakePr) => viewOf(pr, { state: "CLOSED" }),
	pending: (pr: FakePr) => viewOf(pr, { statusCheckRollup: [checkRun("IN_PROGRESS", "")] }),
	failing: (pr: FakePr) => viewOf(pr, { statusCheckRollup: [checkRun("COMPLETED", "FAILURE")] }),
	changesRequested: (pr: FakePr) => viewOf(pr, { reviewDecision: "CHANGES_REQUESTED" }),
	reviewRequired: (pr: FakePr) => viewOf(pr, { reviewDecision: "REVIEW_REQUIRED" }),
	readFails: (stderr: string): FakePrView => ({ kind: "failed", exitCode: 1, stderr }),
};

interface AgyStep {
	readonly command: string;
	readonly hook: boolean;
}

const diff = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n";

const ghScript = (node: string, state: string) => String.raw`#!${node}
import fs from "node:fs";

const state = ${state};
const argv = process.argv.slice(2);
const call = { argv, cwd: process.cwd(), role: process.env.PI_OWNED_WORK_ROLE ?? null, hasSock: Boolean(process.env.PI_OWNED_WORK_SOCK) };
fs.appendFileSync(state + "/gh-trace.jsonl", JSON.stringify(call) + "\n");
fs.appendFileSync(state + "/outside-trace.jsonl", JSON.stringify({ tool: "gh", argv }) + "\n");

const nextView = () => {
	const views = JSON.parse(fs.readFileSync(state + "/pr-views.json", "utf8"));
	const counter = state + "/pr-views.idx";
	const read = fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0;
	fs.writeFileSync(counter, String(read + 1));
	return views[Math.min(read, views.length - 1)];
};

const [command, sub] = argv;
if (command === "pr" && sub === "view") {
	const view = nextView();
	if (view.kind === "failed") {
		process.stderr.write(view.stderr + "\n");
		process.exit(view.exitCode);
	}
	console.log(JSON.stringify(view.json));
} else if (command === "pr" && sub === "diff") {
	process.stdout.write(fs.readFileSync(state + "/pr-diff.txt", "utf8"));
} else {
	console.log("ok " + argv.join(" "));
}
`;

const gitScript = ({ node, traced }: { readonly node: string; readonly traced: string }) =>
	`#!/bin/sh
exec ${shellWord(node)} ${shellWord(traced)} "$@"
`;

const tracedGitScript = (git: string, state: string) => String.raw`import fs from "node:fs";
import { spawnSync } from "node:child_process";

const git = ${git};
const state = ${state};
const argv = process.argv.slice(2);
const globalValues = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
const pushValues = new Set(["-o", "--push-option", "--receive-pack", "--exec", "--repo"]);

const real = (env = process.env) => process.exit(spawnSync(git, argv, { stdio: "inherit", env }).status ?? 1);
const trace = (push) => fs.appendFileSync(state + "/git-trace.jsonl", JSON.stringify({ argv, cwd: process.cwd(), push }) + "\n");

let at = 0;
while (at < argv.length && argv[at].startsWith("-")) at += globalValues.has(argv[at]) ? 2 : 1;
if (argv[at] !== "push") {
	trace(null);
	real();
}

const rest = argv.slice(at + 1);
let remote = "origin";
for (let index = 0; index < rest.length; index += 1) {
	if (pushValues.has(rest[index])) index += 1;
	else if (!rest[index].startsWith("-")) {
		remote = rest[index];
		break;
	}
}

const named = spawnSync(git, [...argv.slice(0, at), "remote", "get-url", "--push", "--all", remote], { encoding: "utf8" });
const urls = named.status === 0 ? named.stdout.trim().split("\n") : [remote];
const isExternal = (url) => (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? !url.startsWith("file://") : /^[^/]+@[^/]+:/.test(url));
const external = urls.some(isExternal);
trace({ remote, urls, external });
if (!external) real({ ...process.env, GIT_ALLOW_PROTOCOL: "file" });
fs.appendFileSync(state + "/outside-trace.jsonl", JSON.stringify({ tool: "git", argv }) + "\n");
console.log("ok git " + argv.join(" "));
`;

const agyScript = (node: string, state: string) => String.raw`#!${node}
import fs from "node:fs";
import readline from "node:readline";
import { spawn, spawnSync } from "node:child_process";

const state = ${state};
const sessionId = "fake-agy-session-1";
const model = { value: "gemini-4-neon", name: "Gemini 4 Neon" };
const configOptions = [{ id: "model", name: "Model", category: "model", type: "select", currentValue: model.value, options: [model] }];
let cwd = process.cwd();
let running;
let cancelled = false;
let calls = 0;

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const update = (change) => send({ method: "session/update", params: { sessionId, update: change } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const trace = (row) => fs.appendFileSync(state + "/agy-trace.jsonl", JSON.stringify(row) + "\n");

const nextStep = () => {
	const steps = JSON.parse(fs.readFileSync(state + "/agy-commands.json", "utf8"));
	const counter = state + "/agy-commands.idx";
	const index = fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0;
	fs.writeFileSync(counter, String(index + 1));
	return steps[index];
};

const hooked = (id, command) => {
	const toolCall = { id, name: "run_command", args: { CommandLine: command, Cwd: cwd } };
	const payload = { hookEventName: "PreToolUse", conversationId: sessionId, cwd, transcriptPath: state + "/agy-transcript.jsonl", workspacePaths: [cwd], toolCall };
	const ran = spawnSync("agy-hook", { input: JSON.stringify(payload), cwd, env: process.env, encoding: "utf8" });
	try {
		if (ran.status === 0) return JSON.parse(ran.stdout);
	} catch {}
	return { decision: "deny", reason: "agy-hook exited " + ran.status + ": " + (ran.stderr ?? "") + (ran.stdout ?? "") };
};

const finished = (id, row, toolCallId, result) => {
	const ok = result.exitCode === 0;
	const text = result.reason ?? result.stdout + result.stderr;
	update({ sessionUpdate: "tool_call_update", toolCallId, status: ok ? "completed" : "failed", rawOutput: result, content: [{ type: "content", content: { type: "text", text } }] });
	trace({ ...row, exitCode: result.exitCode, signal: result.signal, stdout: result.stdout, stderr: result.stderr });
	say(row.command + " ended with " + (result.signal ?? result.exitCode));
	send({ id, result: { stopReason: cancelled ? "cancelled" : "end_turn" } });
};

const prompted = (id, params) => {
	const prompt = (params.prompt ?? []).filter((block) => block.type === "text").map((block) => block.text).join("\n");
	const step = nextStep();
	cancelled = false;
	if (step === undefined) {
		say("no scripted command left");
		return send({ id, result: { stopReason: "end_turn" } });
	}
	calls += 1;
	const toolCallId = "call_" + calls;
	const hookDecision = step.hook ? hooked(toolCallId, step.command) : null;
	const command = hookDecision?.overwrite?.CommandLine ?? step.command;
	const row = { prompt, command, hookDecision };
	update({ sessionUpdate: "tool_call", toolCallId, title: command, kind: "execute", status: "pending", rawInput: { CommandLine: command } });
	if (hookDecision?.decision === "deny") {
		return finished(id, row, toolCallId, { exitCode: null, signal: null, stdout: "", stderr: "", reason: hookDecision.reason });
	}
	const child = spawn("sh", ["-c", command], { cwd, env: process.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
	running = child;
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (chunk) => (stdout += chunk));
	child.stderr.on("data", (chunk) => (stderr += chunk));
	child.on("close", (exitCode, signal) => {
		running = undefined;
		finished(id, row, toolCallId, { exitCode, signal, stdout, stderr });
	});
	update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress" });
};

const stop = () => {
	if (running === undefined) return;
	cancelled = true;
	process.kill(-running.pid, "SIGTERM");
};

const lines = readline.createInterface({ input: process.stdin });
lines.on("close", stop);
lines.on("line", (line) => {
	if (line.trim() === "") return;
	const { id, method, params = {} } = JSON.parse(line);
	if (method === "initialize") {
		send({ id, result: { protocolVersion: params.protocolVersion, agentInfo: { name: "fake-agy", version: "0.0.1" }, agentCapabilities: {} } });
	} else if (method === "session/new") {
		cwd = params.cwd ?? cwd;
		send({ id, result: { sessionId, configOptions } });
	} else if (method === "session/prompt") {
		prompted(id, params);
	} else if (method === "session/cancel") {
		stop();
	} else if (method === "session/list") {
		send({ id, result: { sessions: [] } });
	} else if (method === "session/set_config_option") {
		send({ id, result: { configOptions } });
	} else if (method !== undefined && id !== undefined) {
		send({ id, result: {} });
	}
});
`;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const defaultPr = { repo: "o/r", number: 42, base: "main", head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };

const traces = ["gh-trace.jsonl", "git-trace.jsonl", "agy-trace.jsonl", "outside-trace.jsonl"];

const scripted = Effect.fn("scripted")(function* (
	fakes: FakeClients,
	file: string,
	rows: ReadonlyArray<FakePrView> | ReadonlyArray<AgyStep>,
) {
	const fs = yield* FileSystem.FileSystem;
	const json = yield* encodeJson(rows);

	yield* fs.writeFileString(`${fakes.stateDir}/${file}.json`, json);
	yield* fs.remove(`${fakes.stateDir}/${file}.idx`, { force: true });
});

export const setPrViews = ({
	fakes,
	views,
}: {
	readonly fakes: FakeClients;
	readonly views: readonly [FakePrView, ...Array<FakePrView>];
}) => scripted(fakes, "pr-views", views);

export const setAgyScript = ({
	fakes,
	steps,
}: {
	readonly fakes: FakeClients;
	readonly steps: ReadonlyArray<AgyStep>;
}) => scripted(fakes, "agy-commands", steps);

export const clearTraces = Effect.fn("clearTraces")(function* (fakes: FakeClients) {
	const fs = yield* FileSystem.FileSystem;

	yield* Effect.forEach(traces, (trace) => fs.writeFileString(`${fakes.stateDir}/${trace}`, ""));
});

export const installFakeClients = Effect.fn("installFakeClients")(function* (
	input: FakeClients & { readonly git: string },
) {
	const fs = yield* FileSystem.FileSystem;
	const node = process.execPath;
	const state = yield* encodeJson(input.stateDir);
	const git = yield* encodeJson(input.git);
	const traced = `${input.dir}/git-traced.mjs`;
	const fakes = { dir: input.dir, stateDir: input.stateDir };

	yield* Effect.forEach([input.dir, input.stateDir], (folder) => fs.makeDirectory(folder, { recursive: true }));
	yield* fs.writeFileString(`${input.dir}/gh`, ghScript(node, state), { mode: 0o755 });
	yield* fs.writeFileString(`${input.dir}/git`, gitScript({ node, traced }), { mode: 0o755 });
	yield* fs.writeFileString(traced, tracedGitScript(git, state));
	yield* fs.writeFileString(`${input.dir}/agy`, agyScript(node, state), { mode: 0o755 });
	yield* fs.writeFileString(`${input.stateDir}/agy-transcript.jsonl`, "");
	yield* fs.writeFileString(`${input.stateDir}/pr-diff.txt`, diff);
	yield* clearTraces(fakes);
	yield* setPrViews({ fakes, views: [FakePrViewSpec.open(defaultPr)] });
	yield* setAgyScript({ fakes, steps: [] });

	return fakes;
});

const GhCall = Schema.Struct({
	argv: Schema.Array(Schema.String),
	cwd: Schema.String,
	role: Schema.OptionFromNullOr(Schema.String),
	hasSock: Schema.Boolean,
});

const Push = Schema.Struct({ remote: Schema.String, urls: Schema.Array(Schema.String), external: Schema.Boolean });

const GitCall = Schema.Struct({
	argv: Schema.Array(Schema.String),
	cwd: Schema.String,
	push: Schema.OptionFromNullOr(Push),
});

const OutsideCall = Schema.Struct({ tool: Schema.Literals(["gh", "git"]), argv: Schema.Array(Schema.String) });

const AgyRun = Schema.Struct({
	prompt: Schema.String,
	command: Schema.String,
	hookDecision: Schema.OptionFromNullOr(Schema.JsonObject),
	exitCode: Schema.OptionFromNullOr(Schema.Finite),
	signal: Schema.OptionFromNullOr(Schema.String),
	stdout: Schema.String,
	stderr: Schema.String,
});

const rowsIn = <Row>(file: string, decode: (line: string) => Effect.Effect<Row, Schema.SchemaError>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const text = yield* fs.readFileString(file);

		return yield* Effect.forEach(linesOf(text), (line) => decode(line));
	});

const decodeGhCall = Schema.decodeEffect(Schema.fromJsonString(GhCall));

const decodeGitCall = Schema.decodeEffect(Schema.fromJsonString(GitCall));

const decodeOutsideCall = Schema.decodeEffect(Schema.fromJsonString(OutsideCall));

const decodeAgyRun = Schema.decodeEffect(Schema.fromJsonString(AgyRun));

export const readGhTrace = (fakes: FakeClients) =>
	rowsIn(`${fakes.stateDir}/gh-trace.jsonl`, (line) => decodeGhCall(line));

export const readGitTrace = (fakes: FakeClients) =>
	rowsIn(`${fakes.stateDir}/git-trace.jsonl`, (line) => decodeGitCall(line));

export const pushesOf = (calls: ReadonlyArray<typeof GitCall.Type>) =>
	Arr.flatMap(calls, ({ argv, cwd, push }) => (Option.isSome(push) ? [{ argv, cwd, push: push.value }] : []));

export const readAgyTrace = (fakes: FakeClients) =>
	rowsIn(`${fakes.stateDir}/agy-trace.jsonl`, (line) => decodeAgyRun(line));

const callsOf =
	(command: string, sub: string) =>
	(calls: ReadonlyArray<typeof GhCall.Type>): ReadonlyArray<typeof GhCall.Type> =>
		Arr.filter(calls, ({ argv }) => argv[0] === command && argv[1] === sub);

export const mergeCallsOf = callsOf("pr", "merge");

const publishing = new Set(["pr create", "pr merge", "stack push", "stack merge"]);

const publishes = ({ tool, argv }: typeof OutsideCall.Type) =>
	tool === "git" || publishing.has(Arr.join(Arr.take(argv, 2), " "));

export const publishedBy = Effect.fn("publishedBy")(function* (fakes: FakeClients) {
	const outside = yield* rowsIn(`${fakes.stateDir}/outside-trace.jsonl`, (line) => decodeOutsideCall(line));

	return Arr.map(Arr.filter(outside, publishes), ({ tool, argv }): ReadonlyArray<string> => [tool, ...argv]);
});

export const viewCallsOf = callsOf("pr", "view");
