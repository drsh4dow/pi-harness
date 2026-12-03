import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { changedFiles, type Files, readManifest, repoOf, stageKey } from "./snapshot-key.ts";

type SnapshotKey = {
	readonly stage: string;
	readonly key: string;
	readonly files: Files;
	readonly builtFrom: string;
	readonly manifest: string;
	readonly state: string | null;
	readonly rekeyedAt?: string;
};

const usage = `usage:
  bun snapshot.ts save <manifest> <stage> <project-dir> <state-dir|-> <prompt-file> <snapshot-dir> [--repo <dir>] [--built-from <text>] [--replace]
  bun snapshot.ts check <manifest> <snapshot-dir> [--repo <dir>]
  bun snapshot.ts rekey <manifest> <stage> <snapshot-dir> [--repo <dir>]`;

const fail = (message: string, code = 2): never => {
	process.stderr.write(`${message}\n`);
	process.exit(code);
};

const git = (dir: string, args: readonly string[]) => {
	const run = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
	if (run.status !== 0) fail(`git ${args.join(" ")} failed in ${dir}: ${run.stderr.trim()}`);
	return run.stdout.trim();
};

const commitOf = (repo: string) => {
	const head = spawnSync("git", ["-C", repo, "rev-parse", "--short=8", "HEAD"], { encoding: "utf8" });
	if (head.status !== 0) return `${repo}, not a git checkout`;
	const dirty = git(repo, ["status", "--porcelain"]) === "" ? "" : " with uncommitted changes";
	return `${repo} at ${head.stdout.trim()}${dirty}`;
};

const readKey = (snapshot: string): SnapshotKey => {
	const path = join(snapshot, "key.json");
	if (!existsSync(path)) fail(`${snapshot} holds no key.json, so it is not a snapshot.`);
	const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		!("stage" in parsed && typeof parsed.stage === "string") ||
		!("key" in parsed && typeof parsed.key === "string") ||
		!("files" in parsed && typeof parsed.files === "object" && parsed.files !== null) ||
		!("builtFrom" in parsed && typeof parsed.builtFrom === "string") ||
		!("manifest" in parsed && typeof parsed.manifest === "string") ||
		!("state" in parsed && (parsed.state === null || typeof parsed.state === "string"))
	) {
		return fail(`${path} lacks stage, key, files, builtFrom, manifest or state.`);
	}
	return parsed as SnapshotKey;
};

const writeAtomically = (path: string, text: string) => {
	const partial = `${path}.partial-${String(process.pid)}`;
	writeFileSync(partial, text);
	renameSync(partial, path);
};

const keyText = (key: SnapshotKey) => `${JSON.stringify(key, null, "\t")}\n`;

const save = (
	[manifest, stage, project, state, prompt, snapshot]: readonly string[],
	options: { readonly repo: string | undefined; readonly builtFrom: string | undefined; readonly replace: boolean },
) => {
	if (
		manifest === undefined ||
		stage === undefined ||
		project === undefined ||
		state === undefined ||
		prompt === undefined ||
		snapshot === undefined
	) {
		return fail(usage);
	}
	const repo = options.repo ?? repoOf(manifest);
	const current = stageKey(readManifest(manifest), stage, repo);
	if (git(project, ["status", "--porcelain"]) !== "") {
		fail(`${project} has uncommitted changes, and a snapshot keeps only main. Commit them or save a clean clone.`);
	}
	const head = git(project, ["log", "-1", "--format=%h %s", "main"]);
	const target = resolve(snapshot);
	if (existsSync(target) && !options.replace) fail(`${target} already exists. Pass --replace to replace it.`);
	const partial = `${target}.partial-${String(process.pid)}`;
	rmSync(partial, { recursive: true, force: true });
	mkdirSync(join(partial, "state"), { recursive: true });
	git(project, ["bundle", "create", join(partial, "project.bundle"), "main"]);
	if (state !== "-") cpSync(state, join(partial, "state"), { recursive: true });
	cpSync(prompt, join(partial, "prompt.txt"));
	const stateFolder = state === "-" ? null : `${basename(dirname(resolve(state)))}/${basename(resolve(state))}`;
	const key: SnapshotKey = {
		...current,
		builtFrom: options.builtFrom ?? commitOf(repo),
		manifest: relative(repoOf(manifest), resolve(manifest)),
		state: stateFolder,
	};
	writeFileSync(join(partial, "key.json"), keyText(key));
	rmSync(target, { recursive: true, force: true });
	renameSync(partial, target);
	process.stdout.write(`saved ${stage} ${key.key} at ${target}\nmain ${head}\nstate ${stateFolder ?? "none"}\n`);
};

const check = ([manifest, snapshot]: readonly string[], repoOption: string | undefined) => {
	if (manifest === undefined || snapshot === undefined) return fail(usage);
	const stored = readKey(snapshot);
	const repo = repoOption ?? repoOf(manifest);
	const current = stageKey(readManifest(manifest), stored.stage, repo);
	if (current.key === stored.key) {
		process.stdout.write(`fresh ${stored.stage} ${stored.key} at ${repo}\n`);
		return;
	}
	const changed = changedFiles(stored.files, current.files);
	const reasons =
		changed.length === 0
			? ["key.json's key does not hash its own files, so the key was edited by hand."]
			: changed.map((path) => `changed ${path}`);
	fail(
		[
			`stale ${stored.stage}: ${snapshot} holds key ${stored.key}, and ${repo} gives ${current.key}.`,
			...reasons,
			"Rebuild the snapshot from a run on this checkout, or rekey it once you judge that no change touches the steps before it.",
		].join("\n"),
		1,
	);
};

const rekey = ([manifest, stage, snapshot]: readonly string[], repoOption: string | undefined) => {
	if (manifest === undefined || stage === undefined || snapshot === undefined) return fail(usage);
	const stored = readKey(snapshot);
	if (stored.stage !== stage) fail(`${snapshot} holds stage ${stored.stage}, not ${stage}.`);
	const repo = repoOption ?? repoOf(manifest);
	const current = stageKey(readManifest(manifest), stage, repo);
	const changed = changedFiles(stored.files, current.files);
	writeAtomically(
		join(snapshot, "key.json"),
		keyText({ ...stored, key: current.key, files: current.files, rekeyedAt: commitOf(repo) }),
	);
	const lines = changed.length === 0 ? ["no file changed"] : changed.map((path) => `changed ${path}`);
	process.stdout.write(`${[...lines, `rekeyed ${stage} ${stored.key} to ${current.key}`].join("\n")}\n`);
};

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { repo: { type: "string" }, "built-from": { type: "string" }, replace: { type: "boolean", default: false } },
});
const [command, ...rest] = positionals;
if (command === "save") save(rest, { repo: values.repo, builtFrom: values["built-from"], replace: values.replace });
else if (command === "check") check(rest, values.repo);
else if (command === "rekey") rekey(rest, values.repo);
else fail(usage);
