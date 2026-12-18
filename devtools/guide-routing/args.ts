import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { UsageError } from "#devtools/harness/index.ts";
import type { Case, Model } from "./contract.ts";
import { extra, pairs } from "./pairs/index.ts";
import { starters } from "./starters/index.ts";

export const cases = new Map<string, Case>(Rec.toEntries({ ...starters, ...extra }));

const slots = {
	astra: [...cases.keys(), "P2"],
	opus: [...Arr.filter(Rec.keys(starters), (name) => /^[ADF]/u.test(name)), "P1"],
	neon: ["P3"],
} satisfies Record<Model, ReadonlyArray<string>>;

const usage =
	"usage: bun devtools/guide-routing/index.ts --list | --model astra|opus|neon --out /absolute/new-directory SLOT...";

const misused = (message: string) => UsageError.make({ message: `${message}\n${usage}` });

const isModel = Schema.is(Schema.Literals(["astra", "opus", "neon"]));

export const listing = Arr.join(
	[
		...Arr.map(Rec.toEntries(slots), ([model, names]) => `${model} ${Arr.join(names, " ")}`),
		...Arr.map(Rec.toEntries(pairs), ([skill, [positive, negative]]) => `${skill}: +${positive} -${negative}`),
	],
	"\n",
);

const barred = /\b(?:eval|test|judge|experiment|rubric|score|compare|benchmark|candidate|arena)\b/iu;

export const questions = ({ prompts, files }: Case) => {
	const texts = [...prompts, ...Rec.keys(files), ...Rec.values(files)];

	return Arr.some(texts, (text) => barred.test(text))
		? misused("barred word in prompt or fixture")
		: Effect.succeed(prompts);
};

export const selection = Effect.fn("selection")(function* (args: ReadonlyArray<string>) {
	const [first, value, second, other, ...names] = args;

	const flags = new Map([
		[first, value],
		[second, other],
	]);

	const model = flags.get("--model");
	const out = flags.get("--out");

	if (first === "--list" && args.length === 1) {
		return { kind: "list" } as const;
	}

	if (!isModel(model) || out === undefined || names.length === 0) {
		return yield* misused("supply a model, output path and slots, or --list");
	}

	if (new Set(names).size !== names.length) {
		return yield* misused("duplicate slot");
	}

	for (const slot of names) {
		if (!Arr.contains(slots[model], slot)) {
			return yield* misused(`unknown slot for ${model} (see --list)`);
		}

		const scenario = cases.get(slot);

		if (scenario !== undefined) {
			yield* questions(scenario);
		}
	}

	return { kind: "run", model, out, names } as const;
});

export const outputFolder = Effect.fn("outputFolder")(function* (out: string) {
	const path = yield* Path.Path;
	const fs = yield* FileSystem.FileSystem;
	const home = yield* Config.NonEmptyString("HOME");
	const root = yield* fs.realPath(`${import.meta.dirname}/../..`);

	const live = yield* fs
		.realPath(`${home}/.pi`)
		.pipe(
			Effect.catchReason("PlatformError", "NotFound", () =>
				fs.realPath(home).pipe(Effect.map((dir) => `${dir}/.pi`)),
			),
		);

	if (!path.isAbsolute(out)) {
		return yield* misused("--out must be absolute");
	}

	const parent = yield* fs
		.realPath(path.dirname(out))
		.pipe(Effect.mapError(() => misused("--out needs an existing parent directory")));

	const folder = path.join(parent, path.basename(out));

	if (Arr.some([root, live], (dir) => folder === dir || Str.startsWith(`${dir}/`)(folder))) {
		return yield* misused("--out must be outside the checkout and live config");
	}

	yield* fs
		.makeDirectory(folder, { mode: 0o700 })
		.pipe(Effect.mapError(() => misused("cannot create --out; use a new, writable path")));

	return folder;
});
