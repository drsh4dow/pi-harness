import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Run } from "#devtools/driver/index.ts";

export const systemMarker = "PI-SYSTEM-PROMPT-MARKER-Q7ZK4";

export const markerInAppendSystemPrompt = () => ({ ".pi/agent/APPEND_SYSTEM.md": { marker: systemMarker } });

const lowOnlyCatalog = {
	models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low"] }],
	modes: [],
	commands: [],
	contextWindow: 1_048_576,
};

export const lowOnlyCatalogFile = () => ({ ".pi/agent/antigravity/catalog.json": lowOnlyCatalog });

const Request = Schema.Struct({
	method: Schema.String,
	params: Schema.Struct({ sessionId: Schema.optionalKey(Schema.String) }),
});

const decodeRequest = Schema.decodeUnknownOption(Schema.fromJsonString(Request));

export const requestsIn = (lines: ReadonlyArray<string>) => Arr.getSomes(Arr.map(lines, (line) => decodeRequest(line)));

const runFolderOf = (run: Run) => Str.slice(0, -"/home".length)(run.home);

const rpcOutOf = (run: Run) => `${runFolderOf(run)}/root.out.jsonl`;

export const pluginDirOf = (run: Run) => `${run.home}/.gemini/config/plugins/pi-harness`;

const framesOf = (run: Run) => `${runFolderOf(run)}/agy-frames`;

const loggingAgyShim = (frames: string, agy: string) => `#!/bin/bash
mkdir -p '${frames}'
echo "$$ $*" >>'${frames}/spawns.txt'
env | grep -E '^(PI_OWNED_WORK_|HC_TERMINAL_ID|ANTIGRAVITY_)' >'${frames}/'$$.env
[ "$1" = acp ] || exec '${agy}' "$@"
tee -a '${frames}/'$$.out.jsonl | '${agy}' "$@" | tee -a '${frames}/'$$.in.jsonl
exit "\${PIPESTATUS[1]}"
`;

export const installShim = Effect.fn("installShim")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const agy = Bun.which("agy") ?? "/agy-is-not-on-PATH";

	yield* fs.writeFileString(`${runFolderOf(run)}/bin/agy`, loggingAgyShim(framesOf(run), agy), { mode: 0o755 });
});

export const linesOf = (text: string) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty);

export const rpcOut = Effect.fn("rpcOut")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const text = yield* fs.readFileString(rpcOutOf(run));

	return linesOf(text);
});

export const readLines = Effect.fn("readLines")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;

	if (!(yield* fs.exists(file))) {
		return [];
	}

	const text = yield* fs.readFileString(file);

	return linesOf(text);
});

export const spawnsOf = (run: Run) => readLines(`${framesOf(run)}/spawns.txt`);

export const spawnFramesIn = Effect.fn("spawnFramesIn")(function* (
	run: Run,
	pid: string,
	kind: "out.jsonl" | "in.jsonl" | "env",
) {
	return yield* readLines(`${framesOf(run)}/${pid}.${kind}`);
});

export const framesIn = Effect.fn("framesIn")(function* (run: Run, direction: "out" | "in") {
	const fs = yield* FileSystem.FileSystem;
	const folder = framesOf(run);
	const made = yield* fs.exists(folder);
	const files = made ? yield* fs.readDirectory(folder) : [];
	const ours = Arr.filter(files, Str.endsWith(`.${direction}.jsonl`));

	const lines = yield* Effect.forEach(ours, (file) => readLines(`${folder}/${file}`));

	return Arr.flatten(lines);
});

const modifiedAt = Effect.fn("modifiedAt")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;

	if (!(yield* fs.exists(file))) {
		return Option.none<number>();
	}

	const { mtime } = yield* fs.stat(file);

	return Option.map(mtime, (date) => date.getTime());
});

export const bundlesBuiltSincePiStarted = Effect.fn("bundlesBuiltSincePiStarted")(function* (run: Run) {
	const started = yield* modifiedAt(`${runFolderOf(run)}/bin/pi`);
	const bundles = [`${run.agentDir}/build/cmd/agy-hook.js`, `${run.home}/.pi/agent/build/cmd/agy-hook.js`];

	return yield* Effect.filter(bundles, (bundle) =>
		Effect.map(modifiedAt(bundle), (built) =>
			Option.exists(Option.all([built, started]), ([at, start]) => at >= start),
		),
	);
});
