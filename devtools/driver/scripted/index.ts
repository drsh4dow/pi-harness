import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { rootIdentity, workerIdentity } from "#src/features/prompt/index.ts";
import { type Asked, askedOf } from "./asked.ts";
import { type Turn, type Usage, responseOf } from "./turn.ts";

export const nativeRules = `<rules>
Use bash for file operations like ls, rg, find
Use read to examine files instead of cat or sed.
You can inspect PI_* environment variables for current model and session details.
Use edit for targeted changes. Batch changes to one file in a single call.
Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.
Use write only for new files or complete rewrites.
Be concise in your responses
Show file paths clearly when working with files
Prefer codemode over multiple tool calls
</rules>`;

const routed = (system: string) =>
	Str.split(system, "<skills>").length === 2 &&
	Str.split(system, "<rules>").length === 2 &&
	Str.includes(nativeRules)(system) &&
	Str.includes("\nwriting-for-agents:")(system) &&
	!Str.includes("\nno-prose:")(system);

export const isWorkerPrompt = (system: string) =>
	routed(system) &&
	Str.startsWith(rootIdentity)(system) &&
	Str.includes(`<role>\n${workerIdentity}`)(system) &&
	Str.includes("You are working for the operator.")(system) &&
	Str.includes("<non_negotiables>")(system) &&
	Str.includes("<principles dir=")(system) &&
	Str.includes("<playbooks dir=")(system) &&
	!Str.includes("<primary>")(system) &&
	Str.includes("<subagents>")(system);

export const matchesClaudePrimaryPrompt = Effect.fn("matchesClaudePrimaryPrompt")(function* (agentDir: string) {
	const fs = yield* FileSystem.FileSystem;
	const shared = yield* fs.readFileString(`${agentDir}/SYSTEM.md`);
	const primary = yield* fs.readFileString(`${agentDir}/primary.md`);

	return (system: string) =>
		Str.startsWith(`${Str.trim(shared)}\n\n${Str.trim(primary)}\n`)(system) &&
		!Str.includes(workerIdentity)(system) &&
		routed(system);
});

export type { Asked } from "./asked.ts";

export { fakeServer } from "./server.ts";

export { Turn } from "./turn.ts";

export type { Call } from "./turn.ts";

interface ScriptedProvider extends Schema.JsonObject {
	readonly baseUrl: string;
	readonly compat: { readonly supportsMessageThreads: false };
}

export interface Scripted {
	readonly provider: (name: string) => ScriptedProvider;
	readonly asked: () => ReadonlyArray<Asked>;
}

export interface Script {
	readonly reply: (asked: Asked, body: string) => Turn;
	readonly usage?: Usage;
}

const providerOf = (url: string) =>
	Option.fromNullishOr(/^\/(?<name>[^/]+)\/v1\/messages$/u.exec(new URL(url).pathname)?.groups?.["name"]);

class ReplyThrew extends Schema.TaggedError<ReplyThrew, { readonly brand: unique symbol }>()("ReplyThrew", {
	message: Schema.String,
}) {}

const broken = (message: string) =>
	Response.json({ type: "error", error: { type: "api_error", message } }, { status: 500 });

export const scripted = ({ reply, usage = { input: 100, output: 5 } }: Script): Scripted => {
	const log: Array<Asked> = [];

	const answer = (provider: string, request: Request) =>
		Effect.gen(function* () {
			const body = yield* Effect.promise(() => request.text());
			const asked = yield* askedOf({ provider, body });

			log.push(asked);

			const turn = yield* Effect.try({
				try: () => reply(asked, body),
				catch: (error) => ReplyThrew.make({ message: Predicate.isError(error) ? error.message : String(error) }),
			});

			return yield* responseOf({ turn, answering: { id: String(log.length), model: asked.model, usage } });
		}).pipe(Effect.match({ onFailure: ({ message }) => broken(message), onSuccess: (response) => response }));

	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request) =>
			Option.match(providerOf(request.url), {
				onNone: () => new Response("not found", { status: 404 }),
				onSome: (provider) => Effect.runPromise(answer(provider, request)),
			}),
	});

	server.unref();

	return {
		provider: (name) => ({
			baseUrl: `http://127.0.0.1:${String(server.port)}/${name}`,
			compat: { supportsMessageThreads: false },
		}),
		asked: () => [...log],
	};
};
