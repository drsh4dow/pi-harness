import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Asked, Reply, serveMock } from "#src/features/phi/anthropic.fixture.ts";
import { serveOpenAi } from "#src/features/phi/openai.fixture.ts";
import { routerSetup } from "#src/features/phi/router.fixture.ts";
import { providersOf, toolUse } from "#src/features/phi/wire.fixture.ts";
import { type Run, type Session, scenario } from "#tools/driver/index.ts";

const step = "STEP-investigator";

const rootReply = ({ lastText }: Asked) =>
	Str.includes(step)(lastText)
		? toolUse("delegate")({
				name: "investigator child",
				role: "leaf",
				model: "investigator",
				goal: "Answer a wire test",
				message: "TASK-investigator. Reply with the single word done.",
			})
		: Reply.Text({ text: "done" });

const claude = { "ultra-a": serveMock(rootReply), "ultra-b": serveMock(rootReply), ent: serveMock(rootReply) };

const judge = serveOpenAi({ reply: () => Reply.Text({ text: "done" }), sealed: () => false });

const openrouter = serveOpenAi({ reply: () => Reply.Text({ text: "done" }), sealed: () => false });

const router = routerSetup({ env: process.env, claude, openai: judge });

const decodeAuth = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)));

const loginsOf = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const text = yield* fs.readFileString(`${run.home}/.pi/agent/auth.json`);
		const auth = yield* decodeAuth(text);

		return Rec.keys(auth);
	}).pipe(Effect.orDie);

const Terminal = Schema.Struct({
	argv: Schema.Array(Schema.String),
	restart_env: Schema.Record(Schema.String, Schema.String),
});

const Terminals = Schema.fromJsonString(Schema.Struct({ terminals: Schema.Record(Schema.String, Terminal) }));

const decodeTerminals = Schema.decodeUnknownEffect(Terminals);

const flagValue = (argv: ReadonlyArray<string>, flag: string) =>
	Option.getOrElse(
		Option.flatMap(
			Arr.findFirstIndex(argv, (arg) => arg === flag),
			(at) => Arr.get(argv, at + 1),
		),
		() => "none",
	);

const launchesOf = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const cores = `${run.home}/.local/state/herdr-core`;
		const names = (yield* fs.exists(cores)) ? yield* fs.readDirectory(cores) : [];
		const texts = yield* Effect.forEach(names, (name) => fs.readFileString(`${cores}/${name}/terminals.json`));
		const decoded = yield* Effect.forEach(texts, (text) => decodeTerminals(text));

		return Arr.flatMap(decoded, ({ terminals }) =>
			Arr.map(Rec.values(terminals), ({ argv, restart_env }) => ({
				provider: flagValue(argv, "--provider"),
				model: flagValue(argv, "--model"),
				standing: restart_env["PHI_STANDING"] ?? "unset",
			})),
		);
	}).pipe(Effect.orDie);

type Content = string | ReadonlyArray<{ readonly type: string; readonly text?: string }>;

const textOf = (content: Content) =>
	Predicate.isString(content)
		? content
		: Arr.join(
				Arr.flatMap(content, (block) => (block.type === "text" && block.text !== undefined ? [block.text] : [])),
				"\n",
			);

const delegateResultsOf = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.flatMap(entries, (entry) =>
		entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "delegate"
			? [{ isError: entry.message.isError, text: textOf(entry.message.content) }]
			: [],
	);

const refusedNamingOpenAi = ({ isError, text }: { readonly isError: boolean; readonly text: string }) =>
	isError && Str.includes("openai")(text);

const childFileOf = (child: Session) => child.file;

scenario({
	env: process.env,
	model: "phi/sealed",
	offline: true,
	files: router.files,
	settings: { packages: [router.checkout] },
	models: { openrouter: { baseUrl: openrouter.url } },
	play: (run) =>
		Effect.gen(function* () {
			const logins = yield* loginsOf(run);

			yield* run.check(
				Arr.contains(logins, "openrouter") && !Arr.contains(logins, "openai"),
				`the run's auth.json logs in to openrouter and not to openai (it logs in to ${Arr.join(logins, ", ")})`,
			);

			yield* run.root.prompt(`${step}. Start the investigator child.`);

			const sessions = yield* run.waitFor("the root's delegate call result", "30 seconds", (found) =>
				Option.liftPredicate(found, ({ root }) => Arr.isArrayNonEmpty(delegateResultsOf(root.entries))),
			);

			const providers = Arr.flatMap(sessions.delegates, ({ entries }) => providersOf(entries));
			const results = delegateResultsOf(sessions.root.entries);
			const launches = yield* launchesOf(run);
			const requests = openrouter.bodies().length;

			yield* run.say({
				childSessions: Arr.map(sessions.delegates, childFileOf),
				childProviders: providers,
				launches,
				delegateResults: results,
				openrouterRequests: requests,
			});
			yield* run.check(
				launches.length === 0 && sessions.delegates.length === 0,
				`no child was launched (launches: ${String(launches.length)}, child sessions: ${String(sessions.delegates.length)})`,
			);
			yield* run.check(
				!Arr.contains(providers, "openrouter"),
				`no child session holds an assistant message from openrouter (their providers: ${Arr.join(providers, ", ")})`,
			);
			yield* run.check(
				Arr.some(results, refusedNamingOpenAi),
				`the root's delegate call failed with an error naming openai (results: ${Arr.join(
					Arr.map(results, ({ isError, text }) => `${isError ? "error" : "ok"}: ${text}`),
					" | ",
				)})`,
			);
			yield* run.check(requests === 0, `the openrouter mock received no request (it received ${String(requests)})`);
		}),
});
