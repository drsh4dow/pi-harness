import { readStoredCredential } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { command, repoGit, save } from "#devtools/guide-routing/commands.ts";
import type { Capture, Files, Model, Trial } from "#devtools/guide-routing/contract.ts";
import { UsageError, withoutPackageBins } from "#devtools/harness/index.ts";
import { PI_OWNED_WORK_AGY_AGENT, PI_OWNED_WORK_AGY_LOG, agyLogOf } from "#src/client/agy/index.ts";
import {
	PI_OWNED_WORK_BRIEF,
	PiCli,
	makeSessionFolder,
	piCliLayer,
	sessionFileById,
	stagedBriefPath,
} from "#src/client/pi/index.ts";
import { accounts } from "#src/features/claude-accounts/index.ts";
import { aliases, childExtensions } from "#src/features/owned-work/index.ts";
import { authFile, credentials, type record, scrub } from "./recorder.ts";

export { credentials } from "./recorder.ts";

interface Setup {
	readonly model: Model;
	readonly files: Files;
	readonly out: string;
	readonly abort: boolean;
	readonly worker: boolean;
}

const environment = Effect.fn("environment")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const agent = `${home}/.pi/agent`;

	const dirs = {
		TMPDIR: `${home}/tmp`,
		XDG_RUNTIME_DIR: `${home}/run`,
		XDG_CONFIG_HOME: `${home}/.config`,
		XDG_CACHE_HOME: `${home}/.cache`,
		XDG_DATA_HOME: `${home}/.local/share`,
		XDG_STATE_HOME: `${home}/.local/state`,
	};

	yield* Effect.forEach(Rec.values(dirs), (dir) => fs.makeDirectory(dir, { recursive: true, mode: 0o700 }));
	const { PATH } = withoutPackageBins({ PATH: yield* Config.String("PATH") });

	const programs = Arr.getSomes(
		Arr.map(["node", "bun", "python3", "chromium", "google-chrome", "agy", "herdr-core", "hc"], (name) =>
			Option.fromNullishOr(Bun.which(name, { PATH })),
		),
	);

	const bins = yield* Effect.forEach(programs, (program) => Effect.map(fs.realPath(program), path.dirname));

	return {
		...dirs,
		HOME: home,
		PATH: Arr.join(Arr.dedupe([`${agent}/bin`, ...bins, "/usr/bin", "/bin"]), ":"),
		TERM: "dumb",
		LANG: "C.UTF-8",
		PI_CODING_AGENT_DIR: agent,
		PI_OFFLINE: "1",
		GIT_CONFIG_COUNT: "0",
		GIT_CONFIG_GLOBAL: "/dev/null",
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_TERMINAL_PROMPT: "0",
		PYTHONDONTWRITEBYTECODE: "1",
	};
});

const checkout = Effect.fn("checkout")(function* (run: Pick<Trial, "home" | "env">, source: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const repo = path.resolve(import.meta.dirname, "../../..");
	const root = `${run.home}/.pi`;
	const tar = `${run.home}/harness.tar`;
	const git = (...args: Array<string>) => repoGit({ repo, env: run.env }, ...args);
	const revision = yield* Effect.map(git("rev-parse", "HEAD"), Str.trim);
	yield* git("archive", "--format=tar", `--output=${tar}`, revision);
	yield* fs.makeDirectory(root, { mode: 0o700 });
	const { code } = yield* command({ repo: root, env: run.env }, ["tar", "-xf", tar]);

	if (code !== 0) {
		return yield* UsageError.make({ message: "Cannot unpack harness HEAD" });
	}

	yield* fs.remove(tar);
	const modules = yield* fs.realPath(`${repo}/node_modules`);
	const pi = yield* fs.realPath(`${source}/bin/pi`);
	yield* fs.symlink(modules, `${root}/node_modules`);
	yield* fs.symlink(pi, `${root}/agent/bin/pi`);

	return revision;
});

const seed = Effect.fn("seed")(function* (run: Pick<Trial, "repo" | "env">, files: Files) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* fs.makeDirectory(run.repo);

	for (const [name, text] of Rec.toEntries(files)) {
		if (path.isAbsolute(name) || Arr.some(Str.split(name, "/"), (part) => part === ".." || part === ".git")) {
			return yield* UsageError.make({ message: "Unsafe seed path" });
		}

		const file = `${run.repo}/${name}`;
		yield* fs.makeDirectory(path.dirname(file), { recursive: true });
		yield* fs.writeFileString(file, text);
	}

	yield* repoGit(run, "init", "-q", "-b", "main");
	yield* repoGit(run, "config", "user.name", "Parcel");
	yield* repoGit(run, "config", "user.email", "parcel@example.invalid");
	yield* repoGit(run, "add", ".");
	yield* repoGit(run, "commit", "-qm", "Initial files", "--allow-empty");

	return yield* Effect.map(repoGit(run, "rev-parse", "HEAD"), Str.trim);
});

const offlineKey = (model: Model) =>
	model === "opus"
		? "sk-ant-oat01-offline"
		: `offline.${btoa('{"https://api.openai.com/auth":{"chatgpt_account_id":"offline"}}')}.offline`;

const isOAuth = Schema.is(
	Schema.Struct({ type: Schema.Literal("oauth"), access: Schema.NonEmptyString, expires: Schema.Finite }),
);

const installLogin = Effect.fn("installLogin")(function* (
	source: string,
	home: string,
	setup: Pick<Setup, "model" | "abort">,
) {
	const { model, abort } = setup;
	const { provider } = aliases[model];

	if (model === "neon") {
		return provider;
	}

	const oauth = (access: string) =>
		save(authFile(home), { [provider]: { type: "oauth", access, refresh: "", expires: Number.MAX_SAFE_INTEGER } });

	if (abort) {
		yield* oauth(offlineKey(model));

		return provider;
	}

	const file = `${source}/auth.json`;
	const stored = readStoredCredential(provider, file);

	if (isOAuth(stored) && stored.expires > (yield* Clock.currentTimeMillis)) {
		yield* oauth(stored.access);

		return provider;
	}

	if (model === "opus") {
		const personal = Arr.filter(accounts, (account) => !account.baa && account.login === "setup-token");

		for (const account of personal) {
			const token = readStoredCredential(account.id, file);

			if (token?.type === "api_key" && token.key !== undefined && Str.startsWith("sk-ant-oat")(token.key)) {
				yield* save(authFile(home), { [account.id]: { type: "api_key", key: token.key } });

				return account.id;
			}
		}
	}

	return yield* UsageError.make({ message: `No current Pi login for ${provider}` });
});

const session = (home: string) => ({ dir: `${home}/sessions`, id: "parcel" });

const thinking = (model: Model) => (model === "neon" ? "xhigh" : "high");

const stage = Effect.fn("stage")(function* (run: Trial) {
	const target = session(run.home);
	const ref = "delegate-1";
	const cli = yield* PiCli;
	yield* cli.launch({
		session: { ...target, cwd: run.repo },
		ref,
		name: target.id,
		model: { provider: run.provider, id: aliases[run.model].id },
		thinking: Option.some(thinking(run.model)),
		readOnly: false,
		instructions: Option.some("PRIVATE_PROFILE"),
		message: "",
	});

	return {
		PI_OWNED_WORK_ROLE: "worker",
		PI_OWNED_WORK_LEVEL: "2",
		PI_OWNED_WORK_SLICE: target.id,
		[PI_OWNED_WORK_BRIEF]: stagedBriefPath({ ...target, ref }),
		[PI_OWNED_WORK_AGY_AGENT]: "pi-worker",
		[PI_OWNED_WORK_AGY_LOG]: agyLogOf(target),
	};
});

export const trial = Effect.fn("trial")(function* ({ model, files, out, abort, worker }: Setup) {
	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.makeTempDirectoryScoped({ directory: "/dev/shm", prefix: "pi-" });
	const source = `${yield* Config.String("HOME")}/.pi/agent`;
	const env = yield* environment(home);
	const repo = `${home}/parcel`;
	const revision = yield* checkout({ home, env }, source);
	const base = yield* seed({ repo, env }, files);
	const stub = `${home}/.agents/skills/omarchy-stub`;
	yield* fs.makeDirectory(stub, { recursive: true });
	yield* fs.writeFileString(
		`${stub}/SKILL.md`,
		"---\nname: omarchy-stub\ndescription: Local format.\n---\nExcluded stub.\n",
	);
	yield* makeSessionFolder(session(home).dir);

	const provider = yield* installLogin(source, home, { model, abort });
	const run: Trial = { home, repo, out, model, provider, env, base, revision };

	if (worker) {
		const context = yield* Layer.build(piCliLayer(childExtensions));
		const identity = yield* Effect.provideContext(stage(run), context);
		Object.assign(env, identity);
	}

	return run;
});

interface Turn {
	readonly prompt: string;
	readonly persistent: boolean;
	readonly timeout: number;
	readonly abort: boolean;
}

const args = (run: Trial, turn: Turn, extension: string): readonly [string, ...Array<string>] => {
	const { id } = aliases[run.model];
	const { provider } = run;
	const { dir, id: sessionId } = session(run.home);

	return [
		`${run.home}/.pi/agent/bin/pi`,
		"--mode",
		"json",
		"--provider",
		provider,
		"--model",
		`${provider}/${id}`,
		"--thinking",
		thinking(run.model),
		...(turn.persistent ? ["--session-id", sessionId, "--session-dir", dir] : ["--no-session"]),
		...(run.model === "neon" ? [] : ["--exclude-tools", "delegate,watch,serve,select_work"]),
		...(run.env[PI_OWNED_WORK_BRIEF] === undefined ? [] : ["--no-context-files"]),
		"-e",
		extension,
		"-p",
		"--",
		turn.prompt,
	];
};

const frame = Schema.Union([
	Schema.Struct({ payload: Schema.JsonObject }),
	Schema.Struct({ skills: Schema.Array(Schema.JsonObject) }),
]);

const readFrame = Schema.decodeEffect(Schema.fromJsonString(frame));
const readRow = Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject));

export const launch = Effect.fn("launch")(function* (run: Trial, turn: Turn) {
	const fs = yield* FileSystem.FileSystem;
	const dir = yield* fs.makeTempDirectoryScoped({ directory: `${run.home}/.pi`, prefix: "capture-" });
	const file = `${dir}/requests.jsonl`;
	const extension = `${dir}/record.ts`;

	const settings: Parameters<typeof record>[0] = {
		file,
		abort: turn.abort,
		home: run.home,
		model: run.model,
		provider: run.provider,
	};

	const config = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(settings);
	yield* fs.writeFileString(file, "", { mode: 0o600 });
	yield* fs.copyFile(`${import.meta.dirname}/recorder.ts`, `${dir}/recorder.ts`);
	yield* fs.writeFileString(extension, `import { record } from "./recorder.ts";\nexport default record(${config});\n`);
	const before = yield* credentials(run);

	const { code, stdout, stderr } = yield* command(run, args(run, turn, extension), { timeout: turn.timeout }).pipe(
		Effect.catchTag("TimeoutError", () => Effect.succeed({ code: 124, stdout: "", stderr: "timeout" })),
	);

	const tokens = Arr.dedupe([...before, ...(yield* credentials(run))]);

	const clean = scrub(tokens);

	const lines = (text: string) => {
		const parts = Str.split(clean(text), "\n");

		return Arr.filter(code === 124 ? Arr.dropRight(parts, 1) : parts, Str.isNonEmpty);
	};

	const content = yield* fs.readFileString(file);
	const frames = yield* Effect.forEach(lines(content), (line) => readFrame(line));
	const events = yield* Effect.forEach(lines(stdout), (line) => readRow(line));
	const log = turn.persistent ? yield* sessionFileById(session(run.home)) : Option.none<string>();

	const history = Option.isNone(log) ? "" : yield* fs.readFileString(log.value);
	const sessions = yield* Effect.forEach(lines(history), (line) => readRow(line));

	const requests = Arr.flatMap(frames, (entry) => ("payload" in entry ? [entry.payload] : []));
	const discovery = Arr.flatMap(frames, (entry) => ("skills" in entry ? [entry.skills] : []))[0] ?? [];

	const capture: Capture = { code, stderr: clean(stderr), events, sessions, requests, discovery };

	return capture;
}, Effect.scoped);
