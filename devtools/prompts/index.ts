import { getAgentDir } from "@earendil-works/pi-coding-agent";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { harnessEntries, withoutPackageBins } from "#devtools/harness/index.ts";
import { type StagedLaunch, aliases, inheritedEnv, stagedLaunches } from "#src/features/owned-work/index.ts";
import { type Capture, SystemPromptPayload, render } from "./render.ts";

const captureExtension = `${import.meta.dirname}/capture.ts`;

const message = "Capture run: reply with the single word ok.";

const model = `${aliases.code.provider}/${aliases.code.id}`;

const stateFolder = `${import.meta.dirname}/state`;

type Env = Readonly<Record<string, string>>;

interface Run {
	readonly key: string;
	readonly title: string;
	readonly whichPi: string;
	readonly argv: ReadonlyArray<string>;
	readonly env: Env;
}

const userEnv = withoutPackageBins(inheritedEnv(process.env));

class CaptureFailed extends Schema.TaggedError<CaptureFailed, { readonly brand: unique symbol }>()("CaptureFailed", {
	message: Schema.String,
}) {}

const decodePayload = Schema.decodeEffect(Schema.fromJsonString(SystemPromptPayload));

const spawn = Effect.fn("spawn")(function* (argv: ReadonlyArray<string>, cwd: string, env: Env) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const [program = "", ...args] = argv;
	const handle = yield* spawner.spawn(ChildProcess.make(program, args, { cwd, env, stdin: "ignore" }));

	return yield* Effect.all(
		{ code: handle.exitCode, output: handle.all.pipe(Stream.decodeText, Stream.mkString) },
		{ concurrency: 2 },
	);
}, Effect.scoped);

const withCapture = (argv: ReadonlyArray<string>) => {
	const optionsEnd = Option.getOrElse(
		Arr.findLastIndex(argv, (arg) => arg === "--"),
		() => Arr.length(argv),
	);

	return [...Arr.take(argv, optionsEnd), "-e", captureExtension, "-p", ...Arr.drop(argv, optionsEnd)];
};

const capture = Effect.fn("capture")(function* (run: Run, cwd: string, workDir: string) {
	const fs = yield* FileSystem.FileSystem;
	const file = `${workDir}/${run.key}.payload.json`;
	const { code, output } = yield* spawn(withCapture(run.argv), cwd, { ...run.env, PI_PROMPTS_CAPTURE: file });
	const written = yield* fs.exists(file);

	if (!written) {
		return yield* CaptureFailed.make({
			message: `${run.key}: pi exited ${code} before its first request:\n${output}`,
		});
	}

	const payload = yield* Effect.flatMap(fs.readFileString(file), decodePayload);

	return { title: run.title, whichPi: run.whichPi, payload } satisfies Capture;
});

const userAgentDir = getAgentDir();

const stockAgentDir = Effect.fn("stockAgentDir")(function* (harnessRoot: string, into: string) {
	const fs = yield* FileSystem.FileSystem;
	const listed = yield* fs.readDirectory(userAgentDir);
	const gitignore = yield* fs.readFileString(`${harnessRoot}/.gitignore`);
	const shipped = harnessEntries(gitignore);

	yield* fs.makeDirectory(into);
	yield* Effect.forEach(Arr.difference(listed, shipped), (entry) =>
		fs.symlink(`${userAgentDir}/${entry}`, `${into}/${entry}`),
	);

	return into;
});

const whichPiOf = ({ role }: StagedLaunch) =>
	role === "leaf"
		? "A child pi the `delegate` tool started as a leaf, on one bounded task. It has no `delegate` tool and no playbooks."
		: "A child pi the `delegate` tool started as an owner, on one slice. Its `delegate` tool starts leaves only.";

const borrowUserState = Effect.fn("borrowUserState")(function* (agentDir: string) {
	const fs = yield* FileSystem.FileSystem;
	const own = yield* fs.readDirectory(agentDir);
	const user = yield* fs.readDirectory(userAgentDir);

	yield* Effect.forEach(Arr.difference(user, own), (entry) =>
		Effect.acquireRelease(fs.symlink(`${userAgentDir}/${entry}`, `${agentDir}/${entry}`), () =>
			Effect.orDie(fs.remove(`${agentDir}/${entry}`)),
		),
	);
});

const delegateRun = (launch: StagedLaunch, harnessEnv: Env): Run => ({
	key: `delegate-${launch.name}`,
	title: `Delegate \`${launch.name}\` (${launch.role}, level ${String(launch.level)})`,
	whichPi: whichPiOf(launch),
	argv: launch.argv,
	env: { ...withoutPackageBins(launch.env), ...harnessEnv },
});

const piRun = (run: Omit<Run, "argv">, options: ReadonlyArray<string>): Run => ({
	...run,
	argv: ["pi", ...options, "--model", model, "--no-session", "--", message],
});

const captureAll = Effect.fn("captureAll")(function* (harnessRoot: string, project: string, workDir: string) {
	const agentDir = `${harnessRoot}/agent`;
	const harnessEnv = { PI_CODING_AGENT_DIR: agentDir };

	yield* borrowUserState(agentDir);

	const stockDir = yield* stockAgentDir(harnessRoot, `${workDir}/stock-agent`);

	const staged = yield* stagedLaunches({
		cwd: project,
		dir: `${workDir}/delegates`,
		message,
		state: stateFolder,
		env: process.env,
	});

	const run = (each: Run) => capture(each, project, workDir);

	return yield* Effect.all(
		{
			stock: run(
				piRun(
					{
						key: "stock",
						title: "Stock pi",
						whichPi:
							"pi without this harness: no `SYSTEM.md` and no harness extensions but claude-accounts, which adds the model's provider.",
						env: { ...userEnv, PI_CODING_AGENT_DIR: stockDir },
					},
					["-e", `${agentDir}/extensions/claude-accounts/index.ts`],
				),
			),
			root: run(
				piRun(
					{
						key: "root",
						title: "Root agent",
						whichPi: "The pi you start and talk to.",
						env: { ...userEnv, ...harnessEnv },
					},
					[],
				),
			),
			delegates: Effect.forEach(
				Arr.map(staged, (launch) => delegateRun(launch, harnessEnv)),
				run,
				{ concurrency: "unbounded" },
			),
		},
		{ concurrency: "unbounded" },
	);
});

const reportOf = Effect.fn("reportOf")(function* (harnessRoot: string, project: string) {
	const fs = yield* FileSystem.FileSystem;
	const workDir = yield* fs.makeTempDirectoryScoped({ prefix: "pi-prompts-" });
	const { stock, root, delegates } = yield* captureAll(harnessRoot, project, workDir);
	const version = yield* spawn(["pi", "--version"], project, userEnv);

	return { piVersion: Str.trim(version.output), project, captures: [stock, root, ...delegates] };
});

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const harnessRoot = path.resolve(import.meta.dirname, "../..");
	const project = path.resolve(process.argv[2] ?? harnessRoot);
	const report = yield* reportOf(harnessRoot, project);
	const out = `${harnessRoot}/system-prompts.md`;

	yield* fs.writeFileString(out, render(report));
	yield* Effect.log(`wrote ${out}`);
});

NodeRuntime.runMain(program.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
