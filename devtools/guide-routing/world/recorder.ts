import {
	type BeforeProviderRequestEvent,
	type ExtensionAPI,
	readStoredCredential,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Trial } from "#devtools/guide-routing/contract.ts";
import { capturedSkills } from "#src/features/prompt/index.ts";

type Source = Pick<Trial, "home" | "model" | "provider">;

interface Recording extends Source {
	readonly file: string;
	readonly abort: boolean;
}

export const authFile = (home: string) => `${home}/.pi/agent/auth.json`;

export const credentials = Effect.fn("credentials")(function* (run: Source) {
	const fs = yield* FileSystem.FileSystem;
	const file = authFile(run.home);

	if (run.model === "neon" || !(yield* fs.exists(file)) || (yield* fs.realPath(file)) !== file) {
		return [];
	}

	const stored = readStoredCredential(run.provider, file);

	if (stored === undefined) {
		return [];
	}

	return Arr.filter(
		stored.type === "oauth" ? [stored.access, stored.refresh] : [stored.key],
		Schema.is(Schema.NonEmptyString),
	);
});

export const scrub = (keys: ReadonlyArray<string>) => (value: string) =>
	Arr.reduce(keys, value, (text, key) => Str.replaceAll(key, "[redacted]")(text));

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const save = (
	source: Recording,
	frame:
		| { readonly payload: BeforeProviderRequestEvent["payload"] }
		| { readonly skills: ReturnType<typeof capturedSkills> },
) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const text = yield* encode(frame);
		const keys = yield* credentials(source);
		yield* fs.writeFileString(source.file, `${scrub(keys)(text)}\n`, { flag: "a" });
	}).pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

export const record = (source: Recording) => (pi: ExtensionAPI) => {
	pi.on("before_agent_start", ({ systemPromptOptions }) =>
		save(source, { skills: capturedSkills(systemPromptOptions) }),
	);
	pi.on("before_provider_request", ({ payload }, ctx) => {
		if (source.abort) {
			ctx.abort();
		}

		return save(source, { payload });
	});
};
