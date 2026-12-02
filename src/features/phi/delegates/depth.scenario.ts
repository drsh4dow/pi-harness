import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as MutableRef from "effect/MutableRef";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Asked, Reply, serveMock } from "#src/features/phi/anthropic.fixture.ts";
import { serveOpenAi } from "#src/features/phi/openai.fixture.ts";
import { routerSetup } from "#src/features/phi/router.fixture.ts";
import { toolUse, wakeAnswered } from "#src/features/phi/wire.fixture.ts";
import { type Run, type Session, scenario } from "#tools/driver/index.ts";

const ownerModel = "ent/claude-opus-5-5";

interface ExpectedLaunch {
	readonly terminal: string;
	readonly runsOn: string;
}

const owner: ExpectedLaunch = { terminal: "ent-owner", runsOn: ownerModel };

const leaves: ReadonlyArray<ExpectedLaunch & { readonly alias: string }> = [
	{ alias: "judgment", terminal: "judgment-leaf", runsOn: "phi/claude-opus-5-5" },
	{ alias: "divergent", terminal: "divergent-leaf", runsOn: "phi/sealed" },
];

const rootReply = ({ lastText }: Asked) =>
	Str.includes("STEP-owner")(lastText)
		? toolUse("delegate")({
				name: "ent owner",
				role: "owner",
				design: "yours",
				model: ownerModel,
				goal: "Answer a depth test",
				message: "TASK-owner. Start a judgment leaf and a divergent leaf, then reply done.",
			})
		: Reply.Text({ text: "done" });

const started = MutableRef.make(0);

const ownerReply = ({ lastText }: Asked) => {
	const next = Arr.get(leaves, MutableRef.get(started));
	const due = Str.includes("TASK-owner")(lastText) || MutableRef.get(started) > 0;

	if (Str.includes("TASK-leaf")(lastText) || !due || Option.isNone(next)) {
		return Reply.Text({ text: "done" });
	}

	MutableRef.increment(started);

	return toolUse("delegate")({
		name: `${next.value.alias} leaf`,
		role: "leaf",
		model: next.value.alias,
		goal: "Answer a depth test",
		message: `TASK-leaf-${next.value.alias}. Reply done.`,
	});
};

const claude = { "ultra-a": serveMock(rootReply), "ultra-b": serveMock(rootReply), ent: serveMock(rootReply) };

const ent = serveMock(ownerReply);

const openai = serveOpenAi({ reply: () => Reply.Text({ text: "done" }), sealed: () => false });

const router = routerSetup({ env: process.env, claude, openai });

const Terminal = Schema.Struct({
	name: Schema.String,
	argv: Schema.Array(Schema.String),
	restart_env: Schema.Record(Schema.String, Schema.String),
});

const Terminals = Schema.fromJsonString(Schema.Struct({ terminals: Schema.Record(Schema.String, Terminal) }));

const decodeTerminals = Schema.decodeUnknownEffect(Terminals);

const flagValue = (argv: ReadonlyArray<string>, flag: string) =>
	Option.flatMap(
		Arr.findFirstIndex(argv, (arg) => arg === flag),
		(at) => Arr.get(argv, at + 1),
	);

interface Launch {
	readonly terminal: string;
	readonly standing: string;
	readonly model: string;
	readonly ranOn: string;
}

const launchesOf = (run: Run, delegates: ReadonlyArray<Session>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const cores = `${run.home}/.local/state/herdr-core`;
		const names = yield* fs.readDirectory(cores);
		const texts = yield* Effect.forEach(names, (name) => fs.readFileString(`${cores}/${name}/terminals.json`));
		const decoded = yield* Effect.forEach(texts, (text) => decodeTerminals(text));

		return Arr.flatMap(decoded, ({ terminals }) =>
			Arr.map(Rec.values(terminals), ({ name, argv, restart_env }): Launch => {
				const session = flagValue(argv, "--session-id");
				const ran = Arr.findFirst(delegates, ({ id }) => Option.contains(session, id));

				return {
					terminal: name,
					standing: restart_env["PHI_STANDING"] ?? "unset",
					model: Option.getOrElse(
						Option.zipWith(
							flagValue(argv, "--provider"),
							flagValue(argv, "--model"),
							(provider, id) => `${provider}/${id}`,
						),
						() => "none",
					),
					ranOn: Option.getOrElse(
						Option.map(
							Option.flatMap(ran, ({ loaded }) => loaded),
							({ model }) => model,
						),
						() => "nothing recorded",
					),
				};
			}),
		);
	}).pipe(Effect.orDie);

type Content = ReadonlyArray<{ readonly type: string; readonly text?: string }>;

const textOf = (content: Content) =>
	Arr.join(
		Arr.flatMap(content, (block) => (block.type === "text" && block.text !== undefined ? [block.text] : [])),
		"\n",
	);

const delegateResults = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.flatMap(entries, (entry) =>
		entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "delegate"
			? [textOf(entry.message.content)]
			: [],
	);

const ranAsExpected = (run: Run, launches: ReadonlyArray<Launch>) => (expected: ExpectedLaunch) =>
	Effect.gen(function* () {
		const launch = Arr.findFirst(launches, ({ terminal }) => terminal === expected.terminal);

		const seen = Option.getOrElse(
			Option.map(launch, (found) => `${found.ranOn}, ${found.standing}`),
			() => "no launch",
		);

		yield* run.check(
			Option.exists(launch, ({ ranOn, standing }) => ranOn === expected.runsOn && standing === "routing"),
			`the ${expected.terminal} runs on ${expected.runsOn} with PHI_STANDING routing (it runs on ${seen})`,
		);
	});

scenario({
	env: process.env,
	model: "phi/auto",
	offline: true,
	files: router.files,
	settings: { packages: [router.checkout] },
	models: { ent: { baseUrl: ent.url }, openai: { baseUrl: openai.url } },
	play: (run) =>
		Effect.gen(function* () {
			yield* run.root.prompt("STEP-owner. Start the owner.");
			yield* wakeAnswered(run)(1);

			const delegates = yield* run.waitFor("the owner's and both leaves' sessions", "30 seconds", (found) =>
				Option.liftPredicate(found.delegates, (all) => all.length === 1 + leaves.length),
			);

			const launches = yield* launchesOf(run, delegates);

			const owners = Arr.filter(delegates, ({ loaded }) =>
				Option.exists(loaded, ({ model }) => model === ownerModel),
			);

			const results = Arr.flatMap(owners, ({ entries }) => delegateResults(entries));

			yield* Effect.forEach(launches, (launch) => run.say({ ...launch }));
			yield* run.say({ ownerDelegateResults: results });
			yield* Effect.forEach([owner, ...leaves], ranAsExpected(run, launches));
			yield* run.check(
				Arr.some(results, Str.includes("so this delegate runs on phi/sealed")),
				`the owner's divergent call names its substitution with phi/sealed (it got ${Arr.join(results, " | ")})`,
			);
		}),
});
