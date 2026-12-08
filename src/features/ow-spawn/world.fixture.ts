import type { AssistantMessage } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { passthrough } from "#src/client/child-process/index.ts";
import { Gh, GhError } from "#src/client/github/index.ts";
import { piCliLayer, piSessionsLayer } from "#src/client/pi/index.ts";
import { ClaudeUsage, ClaudeUsageError } from "#src/client/providers/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { recordVerdict, type VerdictRecord, verdictsOf } from "#src/features/pr/index.ts";
import { assistantReply } from "#src/primitives/assistant-reply.fixture.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { Models, registryOf } from "./models.ts";
import { owSpawn } from "./spawn.ts";

const scratch = scratchFolder("ow-spawn");

const luna = getBuiltinModel("openai", "gpt-6-luna");

const models = Layer.succeed(Models, {
	load: Effect.succeed({
		getAll: () => [luna],
		getApiKeyForProvider: (provider: string) => Promise.resolve(`key of ${provider}`),
		hasConfiguredAuth: () => true,
	}),
});

export const unloadable = (why: string) =>
	Layer.succeed(Models, { load: registryOf(() => Promise.reject(new Error(why))) });

export const pinned = { repo: "o/r", number: 7, head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", patchId: "6499691" };

const noPullRequest = (pr: string) =>
	Effect.fail(GhError.make({ args: ["gh", "pr", "view", pr], why: "no pull requests found" }));

const gh = Layer.succeed(
	Gh,
	Gh.of({
		view: (pr) =>
			pr === "7"
				? Effect.succeed({
						...pinned,
						ref: "o/r#7",
						url: "https://github.com/o/r/pull/7",
						reviewDecision: Option.none(),
						reviews: [],
						checks: "none",
						state: "OPEN",
					})
				: noPullRequest(pr),
		patchId: (pr) => (pr === "7" ? Effect.succeed(pinned.patchId) : noPullRequest(pr)),
		stackOf: noPullRequest,
	}),
);

const unread = Effect.fail(ClaudeUsageError.make({ message: "this test reads no meters" }));

const noMeters = Layer.mock(ClaudeUsage)({ plan: () => unread, probe: () => unread });

export type Last = Option.Option<AssistantMessage>;

export const answering = (text: string): Last => Option.some(assistantReply({ text }));

export const providerError = (why: string): Last =>
	Option.some(assistantReply({ text: "", stopReason: "error", errorMessage: why }));

const wordOf = (word: ChildProcess.StandardCommand["args"][number]) =>
	Redacted.isRedacted(word) ? Redacted.value(word) : word;

const valueAfter = (argv: ReadonlyArray<string>, flag: string) =>
	Option.flatMap(
		Arr.findFirstIndex(argv, (word) => word === flag),
		(at) => Arr.get(argv, at + 1),
	);

const textOf = ({ content }: AssistantMessage) =>
	Arr.join(
		Arr.flatMap(content, (part) => (part.type === "text" ? [part.text] : [])),
		"",
	);

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json));

const leftAsAgy = (fs: FileSystem.FileSystem, output: string, last: AssistantMessage) =>
	Effect.flatMap(encodeJson({ event: "result", result: { status: "SUCCESS", response: textOf(last) } }), (result) =>
		fs.writeFileString(output, `{"event":"init","conversation_id":"c1"}\n${result}\n`),
	);

const leftAsPi = (argv: ReadonlyArray<string>, cwd: string, last: AssistantMessage) =>
	Effect.sync(() => {
		const dir = Option.getOrThrow(valueAfter(argv, "--session-dir"));
		const session = SessionManager.create(cwd, dir, { id: Option.getOrThrow(valueAfter(argv, "--session-id")) });

		session.appendMessage({ role: "user", content: "Do it.", timestamp: 0 });
		session.appendMessage(last);
	});

const isChild = ({ command, args }: ChildProcess.StandardCommand) =>
	command === "systemd-run" && Arr.contains(args, "--scope");

const leftBy = (fs: FileSystem.FileSystem, last: Last, command: ChildProcess.StandardCommand) => {
	const argv = Arr.map(command.args, wordOf);

	return Option.match(
		Option.filter(last, () => isChild(command)),
		{
			onNone: () => Effect.void,
			onSome: (message) =>
				Option.match(valueAfter(argv, "agy-print"), {
					onNone: () => leftAsPi(argv, command.options.cwd ?? "", message),
					onSome: (output) => leftAsAgy(fs, output, message),
				}),
		},
	);
};

const usagePayload =
	'{"conversation_id":"","status":"SUCCESS","response":"","command":{"name":"usage","data":{"groups":[]}}}';

const record = (file: string) => `printf '%s\\n' "$@" > ${file}`;

export const delegatesIn = (world: string) => `${world}/home/.local/state/pi-agent/delegates`;

export const verdictsIn = (world: string) => `${world}/home/.local/state/pi-agent/verdicts`;

const childScript = (world: string, exit: number) =>
	Arr.join(
		[
			record(`${world}/child.argv`),
			`env > ${world}/child.env`,
			`pwd > ${world}/child.cwd`,
			`ps -o pgid= -p "$$" > ${world}/child.group`,
			`(cd ${delegatesIn(world)} && ls -- *.brief.json *.message) > ${world}/child.staged`,
			`exit ${String(exit)}`,
		],
		"; ",
	);

const fakeOf = (world: string, childExit: number, command: ChildProcess.StandardCommand) => {
	if (isChild(command)) {
		return Option.some(childScript(world, childExit));
	}

	switch (command.command) {
		case "agy": {
			return Option.some(`case "$1" in usage) printf '%s' '${usagePayload}' ;; esac`);
		}

		case "systemctl": {
			return Option.some(`${record(`${world}/systemctl.$2`)}; test "$2" != is-active`);
		}

		case "systemd-run": {
			return Option.some(record(`${world}/watcher.argv`));
		}

		default: {
			return Option.none();
		}
	}
};

const faked = (world: string, childExit: number, command: ChildProcess.StandardCommand) =>
	Option.match(fakeOf(world, childExit, command), {
		onNone: () => command,
		onSome: (script) => ChildProcess.make("sh", ["-c", script, command.command, ...command.args], command.options),
	});

const system = ({
	world,
	childExit,
	last,
}: {
	readonly world: string;
	readonly childExit: number;
	readonly last: Last;
}) =>
	Layer.effect(
		ChildProcessSpawner.ChildProcessSpawner,
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const real = yield* ChildProcessSpawner.ChildProcessSpawner;

			return ChildProcessSpawner.make((command) =>
				ChildProcess.isStandardCommand(command)
					? Effect.andThen(Effect.orDie(leftBy(fs, last, command)), real.spawn(faked(world, childExit, command)))
					: real.spawn(command),
			);
		}),
	);

const Asked = Schema.fromJsonString(
	Schema.Struct({ method: Schema.String, params: Schema.Record(Schema.String, Schema.Json) }),
);

const fakeHc = (path: string, name: string) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const lines: Array<string> = [];

			const server = Bun.listen({
				unix: path,
				socket: {
					data: (socket, chunk) => {
						lines.push(Str.trimEnd(chunk.toString()));
						socket.write(`{"result":{"address":"t5","name":${name}}}\n`);
					},
				},
			});

			return { server, lines };
		}),
		({ server }) =>
			Effect.sync(() => {
				server.stop(true);
			}),
	);

const linesOf = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		fs.readFileString(file).pipe(
			Effect.map((text) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty)),
			Effect.orElseSucceed((): Array<string> => []),
		),
	);

const variable = (line: string) => {
	const [name, ...value] = Str.split(line, "=");

	return [name, Arr.join(value, "=")] as const;
};

const variablesOf = (file: string) => Effect.map(linesOf(file), (lines) => Rec.fromEntries(Arr.map(lines, variable)));

export interface Run {
	readonly world: string;
	readonly argv: ReadonlyArray<string>;
	readonly childExit?: number;
	readonly last?: Last;
	readonly terminalName?: string;
	readonly prompt?: string;
	readonly env?: Readonly<Record<string, string>>;
	readonly earlier?: ReadonlyArray<VerdictRecord>;
	readonly models?: Layer.Layer<Models>;
	readonly verdictsUnwritable?: boolean;
	readonly globalRule?: string;
}

const worldOf = (name: string) => `${scratch}/${name}`;

const leaked = {
	PI_OWNED_WORK_LEVEL: "3",
	PI_OWNED_WORK_ROLE: "owner",
	PI_OWNED_WORK_PUBLISH: "1",
	ANTIGRAVITY_AGENT: "1",
	ANTIGRAVITY_CONVERSATION_ID: "c1",
};

const observed = Effect.fn("observed")(function* (world: string, asked: ReadonlyArray<string>) {
	const fs = yield* FileSystem.FileSystem;
	const stagedDuring = yield* linesOf(`${world}/child.staged`);
	const session = Str.replace(/\..*$/u, "")(stagedDuring[0] ?? "");
	const answer = `${delegatesIn(world)}/${session}.answer.md`;
	const left = yield* Effect.orElseSucceed(fs.readDirectory(delegatesIn(world)), (): Array<string> => []);

	return {
		world,
		session,
		answer,
		answerText: yield* Effect.orElseSucceed(fs.readFileString(answer), () => ""),
		asked: yield* Effect.forEach(asked, (line) => Schema.decodeEffect(Asked)(line)),
		childArgv: yield* linesOf(`${world}/child.argv`),
		childEnv: yield* variablesOf(`${world}/child.env`),
		childCwd: yield* linesOf(`${world}/child.cwd`),
		childGroup: yield* linesOf(`${world}/child.group`),
		ownGroup: yield* linesOf(`${world}/own.group`),
		stagedDuring,
		promptEnv: yield* variablesOf(`${world}/prompt.env`),
		watcher: yield* linesOf(`${world}/watcher.argv`),
		stopped: yield* linesOf(`${world}/systemctl.stop`),
		left: Arr.sort(left, Str.Order),
		records: yield* verdictsOf(verdictsIn(world))(pinned),
	};
});

export const spawnedIn = Effect.fn("spawnedIn")(function* ({
	world: name,
	argv,
	terminalName = '"verify-7"',
	prompt = "echo 'You are a leaf.'",
	env = { HC_TERMINAL_ID: "t5" },
	earlier = [],
	verdictsUnwritable = false,
	globalRule,
}: Run) {
	const fs = yield* FileSystem.FileSystem;
	const world = worldOf(name);

	yield* fs.makeDirectory(`${world}/bin`, { recursive: true });
	yield* fs.makeDirectory(`${world}/home`, { recursive: true });
	yield* fs.writeFileString(`${world}/bin/agy-prompt`, `#!/bin/sh\nenv > ${world}/prompt.env\n${prompt}\n`);
	yield* fs.chmod(`${world}/bin/agy-prompt`, 0o755);
	yield* Effect.forEach(earlier, recordVerdict(verdictsIn(world)));

	if (globalRule !== undefined) {
		yield* fs.makeDirectory(`${world}/home/.gemini/config`, { recursive: true });
		yield* fs.writeFileString(`${world}/home/.gemini/config/AGENTS.md`, globalRule);
	}

	if (verdictsUnwritable) {
		yield* fs.makeDirectory(`${world}/home/.local/state/pi-agent`, { recursive: true });
		yield* fs.writeFileString(verdictsIn(world), "a file where the verdicts folder goes");
	}

	yield* passthrough({ binary: "sh", args: ["-c", `ps -o pgid= -p ${String(process.pid)} > ${world}/own.group`] });

	const hc = yield* fakeHc(`${world}/hc.sock`, terminalName);

	const report = yield* owSpawn({
		argv,
		env: { ...leaked, HOME: `${world}/home`, PATH: Bun.env["PATH"], HC_TERMINAL_SOCKET: `${world}/hc.sock`, ...env },
		cwd: world,
		binDir: `${world}/bin`,
		pid: 4242,
	});

	return { report, ...(yield* observed(world, hc.lines)) };
});

export const servicesOf = (run: Run) => {
	const child = { world: worldOf(run.world), childExit: run.childExit ?? 0, last: run.last ?? answering("done") };

	const services = Layer.mergeAll(
		run.models ?? models,
		gh,
		noMeters,
		piSessionsLayer,
		piCliLayer(["/extensions/owned-work/index.ts"]),
		briefSourcesLayer,
		sourceStampLayer,
		system(child),
	);

	return Layer.provideMerge(services, NodeServices.layer);
};
