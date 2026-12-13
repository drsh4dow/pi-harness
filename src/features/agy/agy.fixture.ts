import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { Run } from "#devtools/driver/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { linesOf } from "#src/primitives/text.ts";

export const runFolderOf = (run: Run) => Str.slice(0, -"/home".length)(run.home);

export const geminiDirOfRun = (run: Run) => `${run.home}/.cache/pi-agent/agy/gemini`;

const framesOf = (run: Run) => `${runFolderOf(run)}/agy-frames`;

const loggingAgyShim = ({ frames, agy }: { readonly frames: string; readonly agy: string }) => `#!/bin/bash
frames='${frames}'
mkdir -p "$frames"
echo "$$ $*" >>"$frames/spawns.txt"
env | grep -E '^(PI_OWNED_WORK_|HC_TERMINAL_ID=|ANTIGRAVITY_)' >"$frames/$$.env"
[ "$1" = acp ] || exec '${agy}' "$@"
readlink -f "$(command -v agy-hook)" >"$frames/$$.hook"
exec '${agy}' "$@" < <(exec tee -a "$frames/$$.out.jsonl") > >(exec tee -a "$frames/$$.in.jsonl")
`;

export const installShim = Effect.fn("installShim")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const { output } = yield* run.exec(["sh", "-c", "command -v agy"]);
	const agy = yield* fs.realPath(Str.trim(output));

	yield* fs.writeFileString(`${runFolderOf(run)}/bin/agy`, loggingAgyShim({ frames: framesOf(run), agy }), {
		mode: 0o755,
	});

	return agy;
});

export const readLines = Effect.fn("readLines")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;

	if (!(yield* fs.exists(file))) {
		return [];
	}

	const text = yield* fs.readFileString(file);

	return linesOf(text);
});

export interface Spawn {
	readonly pid: string;
	readonly args: string;
	readonly env: ReadonlyArray<string>;
	readonly hook: string;
	readonly sent: ReadonlyArray<string>;
	readonly received: ReadonlyArray<string>;
}

const spawnOf = Effect.fn("spawnOf")(function* (run: Run, line: string) {
	const [pid, ...args] = Str.split(line, " ");
	const file = (kind: string) => `${framesOf(run)}/${pid}.${kind}`;
	const text = (kind: string) => Effect.map(readLines(file(kind)), (lines) => Arr.join(lines, "\n"));

	return {
		pid,
		args: Arr.join(args, " "),
		env: yield* readLines(file("env")),
		hook: yield* text("hook"),
		sent: yield* readLines(file("out.jsonl")),
		received: yield* readLines(file("in.jsonl")),
	} satisfies Spawn;
});

export const spawnsOf = Effect.fn("spawnsOf")(function* (run: Run) {
	const lines = yield* readLines(`${framesOf(run)}/spawns.txt`);

	return yield* Effect.forEach(lines, (line) => spawnOf(run, line));
});

export const variableOf =
	(name: string) =>
	({ env }: Spawn) =>
		Option.map(Arr.findFirst(env, Str.startsWith(`${name}=`)), Str.slice(name.length + 1));

export const socketOf = variableOf("PI_OWNED_WORK_SOCK");

export const startedIn = (terminals: ReadonlyArray<string>) => (spawn: Spawn) =>
	Arr.some(terminals, (terminal) => Arr.contains(spawn.env, `HC_TERMINAL_ID=${terminal}`));

const scan = String.raw`for p in /proc/[0-9]*; do
grep -qzx "HOME=$1" "$p/environ" 2>/dev/null || continue
[ "$(readlink "$p/exe" 2>/dev/null)" = "$2" ] && echo "${"$"}{p#/proc/} $(tr '\0' ' ' <"$p/cmdline")"
done; true`;

export const processesOf = Effect.fn("processesOf")(function* (run: Run, exe: string) {
	const { output } = yield* run.exec(["sh", "-c", scan, "sh", run.home, exe]);

	return linesOf(output);
});

export const agyLeft = Effect.fn("agyLeft")(function* (run: Run, agy: string) {
	const gone = processesOf(run, agy).pipe(Effect.map(Arr.isReadonlyArrayEmpty));

	yield* gone.pipe(eventually("10 seconds"), Effect.ignore);

	return yield* processesOf(run, agy);
});

export const unitsOf = (run: Run) =>
	Effect.map(run.exec(["systemctl", "--user", "list-units", "--plain", "--no-legend", "pi-ow-*"]), ({ output }) =>
		linesOf(output),
	);

export const unitsLeft = Effect.fn("unitsLeft")(function* (run: Run, before: ReadonlyArray<string>) {
	const ofRun = (lines: ReadonlyArray<string>) => Arr.filter(lines, Str.includes(runFolderOf(run)));
	const gone = unitsOf(run).pipe(Effect.map((listed) => Arr.isReadonlyArrayEmpty(ofRun(listed))));

	yield* gone.pipe(eventually("20 seconds"), Effect.ignore);

	const after = yield* unitsOf(run);

	return { added: Arr.difference(after, before), ofRun: ofRun(after) };
});

const listing = String.raw`find "$1" -printf '%P %y %s %T@\n' | LC_ALL=C sort | sha256sum`;

export const treeHash = Effect.fn("treeHash")(function* (run: Run, folder: string) {
	const { output } = yield* run.exec(["sh", "-c", listing, "sh", folder]);

	return Str.trim(output);
});
