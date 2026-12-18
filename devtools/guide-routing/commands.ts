import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { exitAndStreamsOf } from "#src/client/child-process/index.ts";
import { git } from "#src/client/git/index.ts";
import type { Files, Trial } from "./contract.ts";

type Project = Pick<Trial, "repo" | "env">;

export const command = Effect.fn("command")(function* (
	run: Project,
	[program, ...args]: readonly [string, ...Array<string>],
	{
		cwd = run.repo,
		env = run.env,
		input,
		timeout = 15,
	}: { readonly cwd?: string; readonly env?: Files; readonly input?: string; readonly timeout?: number } = {},
) {
	const stdin = input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input));

	return yield* exitAndStreamsOf(
		ChildProcess.make(program, args, {
			cwd,
			env,
			stdin,
			forceKillAfter: "3 seconds",
		}),
	).pipe(Effect.timeout(`${timeout} seconds`));
});

export const repoGit = ({ repo, env }: Project, ...args: Array<string>) =>
	git({ args: ["-C", repo, ...args], env, extendEnv: false }).pipe(Effect.timeout("15 seconds"));

export const artifact = Effect.fn("artifact")(function* ({ repo }: Pick<Trial, "repo">, name: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = `${repo}/${name}`;

	const resolved = yield* fs
		.realPath(path)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));

	if (resolved !== `${yield* fs.realPath(repo)}/${name}` || /(?:^|\/)\.\.?(?:\/|$)/u.test(name)) {
		return "";
	}

	const info = yield* fs.stat(path);

	return info.type === "File" && Number(info.size) <= 1_000_000 ? yield* fs.readFileString(path) : "";
});

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Json, { space: 2 }));

export const save = Effect.fn("save")(function* (path: string, data: Schema.Json) {
	const fs = yield* FileSystem.FileSystem;
	const json = yield* encode(data);

	yield* fs.writeFileString(path, `${json}\n`, { mode: 0o600, flag: "wx" });
});
