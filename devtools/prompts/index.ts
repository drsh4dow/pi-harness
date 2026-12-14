import { getAgentDir } from "@earendil-works/pi-coding-agent";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { harnessEntries, withoutPackageBins } from "#devtools/harness/index.ts";
import { exitAndOutputOf } from "#src/client/child-process/index.ts";
import { type StagedLaunch, aliases, inheritedEnv, stagedLaunches } from "#src/features/owned-work/index.ts";
import { agyPromptOf } from "#src/features/prompt/index.ts";
import { type Capture, SystemPromptPayload, render, systemBlocks } from "./render.ts";

const captureExtension = `${import.meta.dirname}/capture.ts`;

const message = "Capture run: reply with the single word ok.";

const model = `${aliases.opus.provider}/${aliases.opus.id}`;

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
	const [program = "", ...args] = argv;

	return yield* exitAndOutputOf(ChildProcess.make(program, args, { cwd, env, stdin: "ignore" }));
});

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

	return { title: run.title, whichPi: run.whichPi, blocks: systemBlocks(payload) } satisfies Capture;
});

const agyRootCapture = Effect.fn("agyRootCapture")(function* (agentDir: string, project: string, skillsFile: string) {
	const fs = yield* FileSystem.FileSystem;
	const written = yield* fs.exists(skillsFile);

	if (!written) {
		return yield* CaptureFailed.make({
			message: `agy-root: root exited without capturing skills at ${skillsFile}`,
		});
	}

	const skills = yield* fs.readFileString(skillsFile);

	const prompt = yield* agyPromptOf({
		agentDir,
		cwd: project,
		env: { PI_AGY_PRIMARY_SKILLS: skills },
		role: "root",
	});

	return {
		title: "Agy root",
		whichPi:
			"The root pi on `antigravity/gemini-4-neon`. pi sends agy only the user's prompts, so `agy acp --agent pi-root` gets this prompt from the `SessionStart` hook of `agy-hook`.",
		blocks: [prompt],
	} satisfies Capture;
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

const whichPiOf = ({ level, readOnly }: StagedLaunch) =>
	level === 3 || readOnly
		? "A worker without the delegate tool."
		: "A worker that can start workers at the final level.";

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
	title: `Delegate \`${launch.name}\` (level ${String(launch.level)})`,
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
		env: process.env,
	});

	const run = (each: Run) => capture(each, project, workDir);

	const rootWithAgy = Effect.gen(function* () {
		const skillsFile = `${workDir}/root.skills.json`;

		const root = yield* run(
			piRun(
				{
					key: "root",
					title: "Root agent",
					whichPi: "The pi you start and talk to.",
					env: { ...userEnv, ...harnessEnv, PI_PROMPTS_SKILLS: skillsFile },
				},
				[],
			),
		);

		const agyRoot = yield* agyRootCapture(agentDir, project, skillsFile);

		return { root, agyRoot };
	});

	const { stock, primary, delegates } = yield* Effect.all(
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
			primary: rootWithAgy,
			delegates: Effect.forEach(
				Arr.map(staged, (launch) => delegateRun(launch, harnessEnv)),
				run,
				{ concurrency: "unbounded" },
			),
		},
		{ concurrency: "unbounded" },
	);

	return { stock, ...primary, delegates };
});

const reportOf = Effect.fn("reportOf")(function* (harnessRoot: string, project: string) {
	const fs = yield* FileSystem.FileSystem;
	const workDir = yield* fs.makeTempDirectoryScoped({ prefix: "pi-prompts-" });
	const { stock, root, agyRoot, delegates } = yield* captureAll(harnessRoot, project, workDir);
	const version = yield* spawn(["pi", "--version"], project, userEnv);

	return { piVersion: Str.trim(version.output), project, captures: [stock, root, agyRoot, ...delegates] };
});

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const harnessRoot = path.resolve(import.meta.dirname, "../..");
	const project = yield* fs.realPath(path.resolve(process.argv[2] ?? harnessRoot));
	const report = yield* reportOf(harnessRoot, project);
	const out = `${harnessRoot}/system-prompts.md`;

	yield* fs.writeFileString(out, render(report));
	yield* Effect.log(`wrote ${out}`);
});

NodeRuntime.runMain(program.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
