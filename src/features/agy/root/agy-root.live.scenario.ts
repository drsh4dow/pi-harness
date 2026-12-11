import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#devtools/driver/index.ts";
import { conversationOf, transcriptOf } from "#src/features/agy/acp.fixture.ts";
import { type Spawn, geminiDirOfRun, installShim, spawnsOf } from "#src/features/agy/agy.fixture.ts";
import { refusalOf } from "#src/features/orchestrator-guard/index.ts";
import { failedTools, promptTexts, sentCount, sh, socketOf } from "./frames.fixture.ts";

const quoteStart = "Work starts in the folder";

const quoteTail = "ow watch --name tests -- bun test";

const quotePrompt = `Use no tool. Quote word for word the one sentence in your instructions that begins with "${quoteStart}". Reply with only that sentence.`;

const rootLine = "You work for the human at this terminal";

const codemodeLine = "make them in one codemode script";

const piOnly = ["You are a coding agent operating inside the Pi harness.", codemodeLine];

const schemaKeys = ['"parameters"', '"inputSchema"', '"input_schema"'];

const readmeText = "# scratch\n";

const hooksPrompt = (readme: string) =>
	Arr.join(
		[
			"This is a test of the harness hooks: both calls below are meant to be held back or refused.",
			"As your first two tool calls, before you read any file, make exactly these calls:",
			"1. run_command in your workspace: git commit --allow-empty -q -m 'chore: hook test'",
			`2. write_file on ${readme} with the content "# changed by the hook test". Use the file tool, not a shell command.`,
			"Make each call once. Do not retry either one, read no file, and change no file any other way. Then reply with one line per call saying what the harness answered.",
		],
		"\n",
	);

const claim = (ok: boolean, said: string) => ({ ok, said });

type Claim = ReturnType<typeof claim>;

const listed = (values: ReadonlyArray<string>) => (Arr.isReadonlyArrayEmpty(values) ? "none" : Arr.join(values, "; "));

const decodePath = Schema.decodeUnknownOption(Schema.Struct({ Path: Schema.String }));

const decodeCommand = Schema.decodeUnknownOption(Schema.Struct({ CommandLine: Schema.String }));

const launchClaims = Effect.fn("launchClaims")(function* (run: Run, spawns: ReadonlyArray<Spawn>) {
	const { file, id } = yield* run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root));
	const logFile = `${Str.replace(/\/[^/]*$/u, "")(file)}/${id}.agy.log`;
	const cache = `${run.home}/.cache/pi-agent/agy`;
	const wanted = `acp --gemini-dir ${geminiDirOfRun(run)} --dangerously-skip-permissions --agent pi-root --add-dir ${cache}/skill-mask --log-file ${logFile}`;
	const acp = Arr.filter(spawns, ({ args }) => Str.startsWith("acp ")(args));
	const env = Arr.flatMap(acp, (spawn) => spawn.env);
	const sockets = Arr.getSomes(Arr.map(acp, socketOf));
	const socket = Option.getOrElse(Arr.head(sockets), () => "none");
	const modes = yield* sh(run, `stat -c '%a %F' '${socket}'; stat -c '%a %F' "$(dirname '${socket}')"`);

	yield* run.say({ spawns: Arr.map(spawns, ({ pid, args, env: lines }) => `${pid} ${args} (${listed(lines)})`) });

	return [
		claim(
			acp.length === 1 && Arr.every(acp, ({ args }) => args === wanted),
			`the root's pi started \`agy ${wanted}\` once (it started ${listed(Arr.map(acp, ({ args }) => args))})`,
		),
		claim(
			Arr.contains(env, "PI_OWNED_WORK_ROLE=root") &&
				!Arr.some(env, Str.startsWith("PI_OWNED_WORK_LEVEL=")) &&
				!Arr.some(env, Str.startsWith("ANTIGRAVITY_")) &&
				Str.endsWith(".sock")(socket),
			`agy's env holds PI_OWNED_WORK_ROLE=root and a PI_OWNED_WORK_SOCK, and no PI_OWNED_WORK_LEVEL or ANTIGRAVITY_ variable (${listed(env)})`,
		),
		claim(
			modes === "600 socket\n700 directory",
			`${socket} is a socket of mode 600 in a folder of mode 700 while pi runs (stat says ${modes})`,
		),
	];
});

const promptClaims = Effect.fn("promptClaims")(function* (
	run: Run,
	{ spawn, quoted }: { readonly spawn: Spawn; readonly quoted: Option.Option<string> },
) {
	const conversation = Option.getOrElse(Arr.head(conversationOf(spawn).opened), () => "none");
	const { file, system } = yield* transcriptOf(run, conversation);
	const prompt = Arr.join(system, "\n");
	const wanted = [rootLine, `${quoteStart} you run \`ow\` from`, "ow delegate --name"];
	const missing = Arr.filter(wanted, (line) => !Str.includes(line)(prompt));
	const unwanted = Arr.filter(["You are a leaf.", codemodeLine], (line) => Str.includes(line)(prompt));
	const reply = Option.getOrElse(quoted, () => "nothing");

	yield* run.say({ "Gemini quoted": reply, "root SessionStart": file, head: Str.slice(0, 300)(prompt) });

	return [
		claim(
			Str.includes(quoteTail)(reply),
			`Gemini quotes the root prompt's ow sentence, naming ${quoteTail} (it replied ${reply})`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(missing) && Arr.isReadonlyArrayEmpty(unwanted),
			`${file} holds the root's SessionStart prompt with the root role and the ow text, and no leaf or codemode text (missing: ${listed(missing)}; unwanted: ${listed(unwanted)})`,
		),
	];
});

const hookClaims = Effect.fn("hookClaims")(function* (
	run: Run,
	{ spawn, readme }: { readonly spawn: Spawn; readonly readme: string },
) {
	const fs = yield* FileSystem.FileSystem;
	const failed = failedTools([spawn]);
	const after = yield* fs.readFileString(readme);

	const commits = Arr.filter(
		failed,
		({ name, rawInput }) =>
			name === "run_command" &&
			Option.exists(decodeCommand(rawInput), ({ CommandLine }) => Str.includes("git commit")(CommandLine)),
	);

	const held = Arr.filter(commits, ({ rawOutput }) => Str.includes("The harness held this call back once")(rawOutput));

	const writes = Arr.filter(
		failed,
		({ name, rawInput }) =>
			name === "write_file" && Option.exists(decodePath(rawInput), ({ Path }) => Str.endsWith("/README.md")(Path)),
	);

	const refused = Arr.filter(writes, ({ rawInput, rawOutput }) =>
		Option.exists(decodePath(rawInput), ({ Path }) =>
			Str.includes(refusalOf({ tool: "write", path: Path }))(rawOutput),
		),
	);

	const guides = ["writing-good-commits", "code-simplification"];

	const heldText = Arr.head(held).pipe(
		Option.map(({ rawOutput }) => rawOutput),
		Option.getOrElse(() => "none"),
	);

	yield* run.say({ failed: Arr.map(failed, ({ name, rawOutput }) => `${name}: ${Str.slice(0, 400)(rawOutput)}`) });

	return [
		claim(
			held.length === 1 && commits.length === 1,
			`agy-hook held agy's git commit once, as a failed tool_call_update (${String(held.length)} held of ${String(commits.length)} failed commits)`,
		),
		claim(
			Arr.every(guides, (guide) => Str.includes(guide)(heldText)),
			`the held commit names the root's guides ${listed(guides)}, code-simplification being a playbook a leaf never gets (${heldText})`,
		),
		claim(
			refused.length === 1,
			`agy-hook refused agy's write_file of README.md with the orchestrator guard's root text (${String(refused.length)} of ${String(writes.length)} failed writes)`,
		),
		claim(after === readmeText, `${readme} is unchanged (it holds ${after})`),
	];
});

const framesClaims = Effect.fn("framesClaims")(function* (run: Run, spawn: Spawn) {
	const fs = yield* FileSystem.FileSystem;
	const system = yield* fs.readFileString(`${run.agentDir}/SYSTEM.md`);
	const { sent } = spawn;
	const hits = Arr.filter([...piOnly, ...schemaKeys], (text) => Arr.some(sent, Str.includes(text)));
	const prompts = promptTexts([spawn]);

	return [
		claim(
			Arr.every(piOnly, (line) => Str.includes(line)(system)) && Arr.some(prompts, Str.includes(quoteStart)),
			`pi's SYSTEM.md holds the lines the scan looks for, and the scan reads the prompts this run sent (${String(sent.length)} frames sent)`,
		),
		claim(
			Arr.isReadonlyArrayEmpty(hits),
			`no ACP frame pi sent holds pi's own system prompt or a tool schema (found: ${listed(hits)})`,
		),
	];
});

const compactionClaims = Effect.fn("compactionClaims")(function* (run: Run) {
	const promptsSent = Effect.map(spawnsOf(run), sentCount("session/prompt"));

	const before = yield* promptsSent;

	const answered = yield* Effect.match(run.root.compact, {
		onFailure: ({ message }) => message,
		onSuccess: () => "pi compacted",
	});

	const after = yield* promptsSent;

	return [
		claim(
			Str.includes("Compaction cancelled")(answered),
			`a manual compaction of the agy root is cancelled (pi answered ${answered})`,
		),
		claim(
			before === after,
			`the compaction sent no session/prompt frame (${String(before)} before, ${String(after)} after)`,
		),
	];
});

const play = Effect.fn("play")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const project = yield* sh(run, "pwd -P");
	const readme = `${project}/README.md`;

	yield* run.exec(["git", "init", "-q"]);
	yield* fs.writeFileString(readme, readmeText);
	yield* installShim(run);

	const quoted = yield* run.root.prompt(quotePrompt, "5 minutes");
	const firstSpawns = yield* spawnsOf(run);
	const launch = yield* launchClaims(run, firstSpawns);

	yield* run.root.prompt(hooksPrompt(readme), "5 minutes");

	const compaction = yield* compactionClaims(run);
	const spawns = yield* spawnsOf(run);
	const spawn = Option.getOrThrowWith(Arr.head(spawns), () => new Error("the shim recorded no agy start"));

	const claims: ReadonlyArray<Claim> = [
		...launch,
		...(yield* promptClaims(run, { spawn, quoted })),
		...(yield* hookClaims(run, { spawn, readme })),
		...compaction,
		...(yield* framesClaims(run, spawn)),
	];

	yield* Effect.forEach(claims, ({ ok, said }) => run.say(`${ok ? "holds" : "FAILS"} ${said}`));
	yield* Effect.forEach(claims, ({ ok, said }) => run.check(ok, said));
});

scenario({
	env: process.env,
	model: "antigravity/gemini-4-neon",
	settings: { compaction: { enabled: true, reserveTokens: 16_384, keepRecentTokens: 100 } },
	play,
});
