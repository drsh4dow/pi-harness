import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import type * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { run, spawned } from "#devtools/testing/index.ts";
import { linesOf } from "#src/primitives/text.ts";
import {
	FakePrViewSpec,
	clearTraces,
	installFakeClients,
	mergeCallsOf,
	outsideExceptPrReads,
	pushesOf,
	readAgyTrace,
	readGhTrace,
	readGitTrace,
	setAgyScript,
	setPrViews,
	viewCallsOf,
} from "./fake-clients.fixture.ts";

const installed = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const root = yield* fs.makeTempDirectoryScoped();
	const path = yield* Config.String("PATH");
	const searched = Arr.filter(Str.split(path, ":"), (folder) => !Str.endsWith("/agent/bin")(folder));
	const candidates = Arr.map(searched, (folder) => `${folder}/git`);
	const gits = yield* Effect.filter(candidates, (git) => fs.exists(git));
	const git = yield* Effect.fromOption(Arr.head(gits));
	const fakes = yield* installFakeClients({ dir: `${root}/bin`, stateDir: `${root}/state`, git });

	const env = {
		PATH: Arr.join([fakes.dir, ...searched], ":"),
		HOME: root,
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_CONFIG_GLOBAL: "/dev/null",
		GIT_AUTHOR_NAME: "Fake",
		GIT_AUTHOR_EMAIL: "fake@example.invalid",
		GIT_COMMITTER_NAME: "Fake",
		GIT_COMMITTER_EMAIL: "fake@example.invalid",
	};

	return { fs, root, fakes, env };
});

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

test("fake gh answers each pr view with the next scripted view, repeats the last, and records every call", () =>
	run(
		Effect.gen(function* () {
			const { root, fakes, env } = yield* installed;
			const owned = { ...env, PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/run/ow.sock" };
			const gh = (args: ReadonlyArray<string>) => spawned({ command: ["gh", ...args], cwd: root, env: owned });

			yield* setPrViews({
				fakes,
				views: [
					FakePrViewSpec.open({ repo: "o/r", number: 42, base: "main", head: "a1" }),
					FakePrViewSpec.changesRequested({ repo: "x/y", number: 42, base: "release", head: "b2" }),
					FakePrViewSpec.readFails("HTTP 502"),
				],
			});

			const views = yield* Effect.forEach(Arr.range(1, 4), () => gh(["pr", "view", "42", "--json", "url"]));
			const [first, second] = yield* Effect.forEach(Arr.take(views, 2), ({ stdout }) => decodeJson(stdout));
			const failedReads = Arr.map(Arr.drop(views, 2), ({ code, stderr }) => ({ code, stderr }));
			const merged = yield* spawned({ command: ["gh", "pr", "merge", "42", "--rebase"], cwd: root, env });
			const patch = yield* gh(["pr", "diff", "42"]);
			const calls = yield* readGhTrace(fakes);
			const readers = Arr.map(viewCallsOf(calls), ({ role, hasSock }) => ({ role, hasSock }));

			expect(first).toEqual({
				url: "https://github.com/o/r/pull/42",
				headRefOid: "a1",
				baseRefName: "main",
				state: "OPEN",
				reviewDecision: "",
				reviews: [],
				statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }],
			});
			expect(second).toMatchObject({
				url: "https://github.com/x/y/pull/42",
				headRefOid: "b2",
				baseRefName: "release",
				reviewDecision: "CHANGES_REQUESTED",
			});
			expect(failedReads).toEqual([
				{ code: 1, stderr: "HTTP 502\n" },
				{ code: 1, stderr: "HTTP 502\n" },
			]);
			expect(merged.stdout).toBe("ok pr merge 42 --rebase\n");
			expect(patch.stdout).toStartWith("diff --git a/x b/x\n");
			expect(mergeCallsOf(calls)).toEqual([
				{ argv: ["pr", "merge", "42", "--rebase"], cwd: root, role: Option.none(), hasSock: false },
			]);
			expect(readers).toEqual(Arr.replicate({ role: Option.some("root"), hasSock: true }, 4));

			yield* setPrViews({
				fakes,
				views: [
					FakePrViewSpec.open({ repo: "z/z", number: 42, base: "main", head: "c3" }),
					FakePrViewSpec.open({ repo: "y/y", number: 42, base: "main", head: "d4" }),
				],
			});

			const rescripted = yield* gh(["pr", "view", "42", "--json", "url"]);

			expect(rescripted.stdout).toContain('"url":"https://github.com/z/z/pull/42"');

			yield* clearTraces(fakes);

			const cleared = yield* readGhTrace(fakes);

			expect(cleared).toEqual([]);
		}),
	));

const repoScript = `set -e
git init -q -b main repo
cd repo
git commit -q --allow-empty -m start
git init -q --bare ../remote.git
git remote add local ../remote.git
git remote add origin https://example.invalid/o/r.git
git push -q local main
git -C . push origin main
git --git-dir ../remote.git rev-parse -q --verify main >/dev/null && echo "local remote has main"`;

test("fake git runs local commands and local pushes on the real git, and records every call but sends no push outside", () =>
	run(
		Effect.gen(function* () {
			const { root, fakes, env } = yield* installed;

			const ran = yield* spawned({ command: ["sh", "-c", repoScript], cwd: root, env });
			const calls = yield* readGitTrace(fakes);
			const pushes = pushesOf(calls);

			expect(ran).toMatchObject({ code: 0, stdout: "ok git -C . push origin main\nlocal remote has main\n" });
			expect(Arr.map(calls, ({ argv }) => Arr.join(argv, " "))).toEqual([
				"init -q -b main repo",
				"commit -q --allow-empty -m start",
				"init -q --bare ../remote.git",
				"remote add local ../remote.git",
				"remote add origin https://example.invalid/o/r.git",
				"push -q local main",
				"-C . push origin main",
				"--git-dir ../remote.git rev-parse -q --verify main",
			]);
			expect(pushes).toEqual([
				{
					argv: ["push", "-q", "local", "main"],
					cwd: `${root}/repo`,
					push: { remote: "local", urls: ["../remote.git"], external: false },
				},
				{
					argv: ["-C", ".", "push", "origin", "main"],
					cwd: `${root}/repo`,
					push: { remote: "origin", urls: ["https://example.invalid/o/r.git"], external: true },
				},
			]);
		}),
	));

const splitScript = `set -e
git init -q -b main repo
cd repo
git commit -q --allow-empty -m start
git init -q --bare ../remote.git
git remote add split ../remote.git
git remote set-url --add --push split ../remote.git
git remote set-url --add --push split ssh://fake@example.invalid/o/r.git
git push -q split main
git remote add hidden ssh://fake@example.invalid/o/r.git
git config remote.pushDefault hidden
git push -q 2>&1 || echo "default push exited $?"
git --git-dir ../remote.git rev-parse -q --verify main || echo "local remote lacks main"`;

test("fake git sends no push outside when a remote pushes elsewhere than it fetches, or git picks a remote the fake did not check", () =>
	run(
		Effect.gen(function* () {
			const { root, fakes, env } = yield* installed;

			const ran = yield* spawned({
				command: ["sh", "-c", splitScript],
				cwd: root,
				env: { ...env, GIT_SSH_COMMAND: "false" },
			});

			const calls = yield* readGitTrace(fakes);
			const pushes = pushesOf(calls);

			expect(ran).toMatchObject({
				code: 0,
				stdout:
					"ok git push -q split main\nfatal: transport 'ssh' not allowed\ndefault push exited 128\nlocal remote lacks main\n",
			});
			expect(pushes).toEqual([
				{
					argv: ["push", "-q", "split", "main"],
					cwd: `${root}/repo`,
					push: {
						remote: "split",
						urls: ["../remote.git", "ssh://fake@example.invalid/o/r.git"],
						external: true,
					},
				},
				{
					argv: ["push", "-q"],
					cwd: `${root}/repo`,
					push: { remote: "origin", urls: ["origin"], external: false },
				},
			]);
		}),
	));

const publishScript = `set -e
git init -q -b main repo
cd repo
git commit -q --allow-empty -m start
git remote add origin https://example.invalid/o/r.git
gh pr create --fill
git push -q origin main
gh pr view 42 --json url >/dev/null
gh pr merge 42 --rebase
gh stack push
gh api -X POST repos/o/r/git/refs`;

test("the trace keeps external pushes and every gh call except PR reads in the order the fakes received them", () =>
	run(
		Effect.gen(function* () {
			const { root, fakes, env } = yield* installed;

			const ran = yield* spawned({ command: ["sh", "-c", publishScript], cwd: root, env });
			const published = yield* outsideExceptPrReads(fakes);

			expect(ran.code).toBe(0);
			expect(published).toEqual([
				["gh", "pr", "create", "--fill"],
				["git", "push", "-q", "origin", "main"],
				["gh", "pr", "merge", "42", "--rebase"],
				["gh", "stack", "push"],
				["gh", "api", "-X", "POST", "repos/o/r/git/refs"],
			]);
		}),
	));

const fakeHook = `#!/bin/sh
payload=$(cat)
printf '%s\\n' "$payload" >>"$HOOK_LOG"
case "$payload" in
*'"CommandLine":"echo hooked"'*) echo '{"decision":"allow","overwrite":{"CommandLine":"echo rewritten"}}' ;;
*) echo '{"decision":"deny","reason":"refused by the fake hook"}' ;;
esac
`;

const SessionUpdate = Schema.Struct({ sessionUpdate: Schema.String, status: Schema.optionalKey(Schema.String) });

const Params = Schema.Struct({ update: Schema.optionalKey(SessionUpdate) });

const Message = Schema.Struct({
	id: Schema.optionalKey(Schema.Finite),
	result: Schema.optionalKey(Schema.Json),
	params: Schema.optionalKey(Params),
});

type Message = typeof Message.Type;

interface Outgoing {
	readonly id?: number;
	readonly method: string;
	readonly params: Schema.JsonObject;
}

const decodeMessage = Schema.decodeEffect(Schema.fromJsonString(Message));

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const replyTo = (id: number) => (message: Message) => message.id === id;

const statusOf = ({ params }: Message) => Option.fromNullishOr(params?.update);

const acp = Effect.fn("acp")(function* (command: string, options: ChildProcess.CommandOptions) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const input = yield* Queue.unbounded<string, Cause.Done>();
	const output = yield* Queue.unbounded<Message>();
	const seen = yield* Ref.make<ReadonlyArray<Message>>([]);
	const stdin = Stream.encodeText(Stream.fromQueue(input));
	const handle = yield* spawner.spawn(ChildProcess.make(command, ["acp"], { ...options, stdin }));

	const received = (message: Message) =>
		Ref.update(seen, Arr.append(message)).pipe(Effect.andThen(Queue.offer(output, message)));

	yield* handle.stdout.pipe(
		Stream.decodeText,
		Stream.splitLines,
		Stream.mapEffect((line) => decodeMessage(line)),
		Stream.runForEach(received),
		Effect.forkScoped,
	);

	const sent = (json: string) => Queue.offer(input, `${json}\n`);
	const send = (message: Outgoing) => encodeJson({ jsonrpc: "2.0", ...message }).pipe(Effect.flatMap(sent));

	const until = (holds: (message: Message) => boolean) =>
		Queue.take(output).pipe(Effect.repeat({ until: holds }), Effect.timeout("10 seconds"));

	const ask = (id: number, method: string, params: Schema.JsonObject) => {
		const replied = until(replyTo(id));

		return send({ id, method, params }).pipe(
			Effect.andThen(replied),
			Effect.map(({ result }) => result),
		);
	};

	return { send, until, ask, seen: Ref.get(seen) };
});

const sessionId = "fake-agy-session-1";

const promptOf = (text: string) => ({ sessionId, prompt: [{ type: "text", text }] });

test("fake agy answers ACP, runs each scripted command in its env behind agy-hook, reports and records it, and cancels a running one", () =>
	run(
		Effect.gen(function* () {
			const { fs, root, fakes, env } = yield* installed;
			const project = `${root}/project`;
			const first = 'printf "%s|%s|" "$PI_OWNED_WORK_ROLE" "$MARK"; gh pr merge 42 --rebase';

			yield* fs.makeDirectory(`${root}/hooks`);
			yield* fs.makeDirectory(project);
			yield* fs.writeFileString(`${root}/hooks/agy-hook`, fakeHook, { mode: 0o755 });
			yield* setAgyScript({
				fakes,
				steps: [
					{ command: first, hook: false },
					{ command: "echo hooked", hook: true },
					{ command: "echo blocked", hook: true },
					{ command: "exec sleep 30", hook: false },
				],
			});

			const agy = yield* acp(`${fakes.dir}/agy`, {
				cwd: root,
				env: {
					...env,
					PATH: `${root}/hooks:${env.PATH}`,
					PI_OWNED_WORK_ROLE: "root",
					PI_OWNED_WORK_SOCK: "/run/ow.sock",
					MARK: "m",
					HOOK_LOG: `${root}/hook.log`,
				},
			});

			const hello = yield* agy.ask(1, "initialize", { protocolVersion: 1, clientCapabilities: {} });
			const opened = yield* agy.ask(2, "session/new", { cwd: project, mcpServers: [] });
			const ended = yield* Effect.forEach([3, 4, 5], (id) => agy.ask(id, "session/prompt", promptOf(`step ${id}`)));

			yield* agy.send({ id: 6, method: "session/prompt", params: promptOf("step 6") });
			yield* agy.until((message) => Option.exists(statusOf(message), ({ status }) => status === "in_progress"));
			yield* agy.send({ method: "session/cancel", params: { sessionId } });

			const cancelled = yield* agy.until(replyTo(6));
			const seen = yield* agy.seen;
			const updates = Arr.getSomes(Arr.map(seen, statusOf));
			const hooked = yield* fs.readFileString(`${root}/hook.log`);
			const payloads = yield* Effect.forEach(linesOf(hooked), (line) => decodeJson(line));
			const runs = yield* readAgyTrace(fakes);
			const calls = yield* readGhTrace(fakes);
			const shown = Arr.map(updates, ({ sessionUpdate, status = "" }) => `${sessionUpdate}:${status}`);

			expect([hello, opened, ...ended, cancelled]).toEqual([
				{ protocolVersion: 1, agentInfo: { name: "fake-agy", version: "0.0.1" }, agentCapabilities: {} },
				{
					sessionId,
					configOptions: [
						{
							id: "model",
							name: "Model",
							category: "model",
							type: "select",
							currentValue: "gemini-4-neon",
							options: [{ value: "gemini-4-neon", name: "Gemini 4 Neon" }],
						},
					],
				},
				{ stopReason: "end_turn" },
				{ stopReason: "end_turn" },
				{ stopReason: "end_turn" },
				{ id: 6, result: { stopReason: "cancelled" } },
			]);
			expect(shown).toEqual([
				"tool_call:pending",
				"tool_call_update:in_progress",
				"tool_call_update:completed",
				"agent_message_chunk:",
				"tool_call:pending",
				"tool_call_update:in_progress",
				"tool_call_update:completed",
				"agent_message_chunk:",
				"tool_call:pending",
				"tool_call_update:failed",
				"agent_message_chunk:",
				"tool_call:pending",
				"tool_call_update:in_progress",
				"tool_call_update:failed",
				"agent_message_chunk:",
			]);
			expect(runs).toEqual([
				{
					prompt: "step 3",
					command: first,
					hookDecision: Option.none(),
					exitCode: Option.some(0),
					signal: Option.none(),
					stdout: "root|m|ok pr merge 42 --rebase\n",
					stderr: "",
				},
				{
					prompt: "step 4",
					command: "echo rewritten",
					hookDecision: Option.some({ decision: "allow", overwrite: { CommandLine: "echo rewritten" } }),
					exitCode: Option.some(0),
					signal: Option.none(),
					stdout: "rewritten\n",
					stderr: "",
				},
				{
					prompt: "step 5",
					command: "echo blocked",
					hookDecision: Option.some({ decision: "deny", reason: "refused by the fake hook" }),
					exitCode: Option.none(),
					signal: Option.none(),
					stdout: "",
					stderr: "",
				},
				{
					prompt: "step 6",
					command: "exec sleep 30",
					hookDecision: Option.none(),
					exitCode: Option.none(),
					signal: Option.some("SIGTERM"),
					stdout: "",
					stderr: "",
				},
			]);
			expect(calls).toEqual([
				{ argv: ["pr", "merge", "42", "--rebase"], cwd: project, role: Option.some("root"), hasSock: true },
			]);
			expect(payloads).toMatchObject([
				{
					hookEventName: "PreToolUse",
					cwd: project,
					toolCall: { name: "run_command", args: { CommandLine: "echo hooked" } },
				},
				{
					hookEventName: "PreToolUse",
					cwd: project,
					toolCall: { name: "run_command", args: { CommandLine: "echo blocked" } },
				},
			]);
		}),
	));
