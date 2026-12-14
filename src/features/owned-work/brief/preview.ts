import { uuidv7 } from "@earendil-works/pi-ai";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { BriefSources, briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { PiCli, piCliLayer } from "#src/client/pi/index.ts";
import { childExtensions, inheritedEnv, launch } from "#src/features/owned-work/child.ts";
import { aliases, namedModel, runsOnAgy } from "#src/features/owned-work/models.ts";
import type { Brief } from "#src/features/owned-work/work.ts";
import { parseProfile } from "./profile.ts";

export interface StagedLaunch {
	readonly name: string;
	readonly level: 2 | 3;
	readonly readOnly: boolean;
	readonly argv: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string>>;
}

const instructionsFolder = `${import.meta.dirname}/../../../../agent/instructions`;

interface Staged extends Omit<Brief, "message"> {
	readonly level: 2 | 3;
}

const bare = (level: 2 | 3): Staged => ({
	name: level === 2 ? "worker" : "nested-worker",
	level,
	model: aliases.opus,
	thinking: Option.none(),
	readOnly: false,
	instructions: Option.none(),
});

const onInstructionsFile = Effect.fn("onInstructionsFile")(function* (file: string) {
	const sources = yield* BriefSources;
	const profile = yield* Effect.flatMap(sources.read(`${instructionsFolder}/${file}`), parseProfile);
	const named = yield* Effect.fromOption(profile.model, () => `instructions file ${file} names no model`);
	const model = yield* namedModel(named);

	const staged: Staged = {
		name: Str.replace(/\.md$/u, "")(file),
		level: 2,
		model,
		thinking: profile.thinking,
		readOnly: profile.readOnly,
		instructions: Option.some({ file, text: profile.text }),
	};

	return staged;
});

interface Staging {
	readonly cwd: string;
	readonly dir: string;
	readonly message: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}

export const stagedLaunches = Effect.fn("stagedLaunches")(function* ({ cwd, dir, message, env }: Staging) {
	const services = yield* piCliLayer(childExtensions).pipe(Layer.merge(briefSourcesLayer), Layer.build);
	const cli = Context.get(services, PiCli);
	const files = yield* Context.get(services, BriefSources).list(instructionsFolder);

	const withInstructions = yield* Effect.provideContext(Effect.forEach(files, onInstructionsFile), services);
	const onPi = Arr.filter(withInstructions, ({ model }) => !runsOnAgy(model));

	return yield* Effect.forEach([...onPi, bare(2), bare(3)], ({ level, ...staged }) =>
		Effect.gen(function* () {
			const brief: Brief = { ...staged, message };

			const spec = yield* launch(cli)({
				brief,
				level,
				childSession: { cwd, dir: `${dir}/${brief.name}`, id: uuidv7() },
				ref: "delegate-1",
				passEnv: inheritedEnv(env),
			});

			const launched: StagedLaunch = {
				name: brief.name,
				readOnly: brief.readOnly,
				level,
				argv: spec.argv,
				env: { ...spec.env, PI_OWNED_WORK_SLICE: `pi-ow-prompts-${brief.name}` },
			};

			return launched;
		}),
	);
});
