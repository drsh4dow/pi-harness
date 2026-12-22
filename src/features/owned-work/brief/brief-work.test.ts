import { afterAll, beforeAll, expect, test } from "bun:test";

import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Rec from "effect/Record";
import * as Str from "effect/String";
import type { Static } from "typebox";

import { scratchFolder } from "#devtools/testing/index.ts";
import { PiCli, piCliLayer } from "#src/client/pi/index.ts";
import { body, callerOf, delegate, fixtures, started } from "#src/features/owned-work/brief.fixture.ts";
import { launch } from "#src/features/owned-work/child.ts";
import { entryKind } from "#src/features/state-folder/index.ts";
import type { DelegateParams } from "./brief.ts";

const root = scratchFolder("owned-work-brief-work-test");

const staging = piCliLayer([]).pipe(Layer.provideMerge(NodeServices.layer), ManagedRuntime.make);

const stateFolder = `${root}/state`;

const repo = `${root}/repo`;

const delegates = `${root}/delegates`;

const canaries = {
	[`${stateFolder}/STATE.md`]: "STATE CANARY",
	[`${stateFolder}/facts.md`]: "FACTS CANARY",
	[`${stateFolder}/owner.md`]: "OWNER CANARY",
	[`${repo}/GLOSSARY.md`]: "GLOSSARY CANARY",
	[`${repo}/CODING_STANDARDS.md`]: "STANDARDS CANARY",
	[`${delegates}/parent.delegate-1.brief.json`]: '{"goal":"PARENT CANARY"}',
	[`${delegates}/sibling.delegate-2.message`]: "SIBLING CANARY",
};

const writeCanaries = Effect.forEach(
	Rec.toEntries(canaries),
	([file, text]) => Effect.promise(() => Bun.write(file, `${text}\n`)),
	{ concurrency: "unbounded" },
);

const gitInit = Effect.promise(() => Bun.$`git init -q ${repo}`.quiet());

beforeAll(() => Effect.runPromise(writeCanaries.pipe(Effect.andThen(gitInit))));

afterAll(() => staging.dispose());

const parentOf = () => {
	const session = SessionManager.inMemory();

	session.appendCustomEntry(entryKind, { folder: stateFolder });
	session.appendMessage({ role: "user", content: "PARENT HISTORY CANARY", timestamp: 0 });

	return { ...callerOf(), cwd: repo, sessionManager: session };
};

const launched = (call: Static<DelegateParams>, id: string, level: 2 | 3) =>
	Effect.gen(function* () {
		const pi = yield* PiCli;
		const fs = yield* FileSystem.FileSystem;

		yield* Effect.promise(() => delegate.execute("call", call, undefined, undefined, parentOf()));

		const { brief, cwd } = yield* Effect.fromOption(Arr.head(started.splice(0)));
		const childSession = { id, cwd, dir: delegates };
		const { argv, env } = yield* launch(pi)({ brief, level, childSession, ref: "delegate-3", passEnv: {} });
		const messageFile = yield* Effect.fromOption(Arr.findLast(argv, Str.startsWith("@")));

		return {
			cwd,
			argv,
			staged: yield* fs.readFileString(`${delegates}/${id}.delegate-3.brief.json`),
			message: yield* fs.readFileString(Str.slice(1)(messageFile)),
			level: env["PI_OWNED_WORK_LEVEL"],
		};
	});

const plainSelection = '{"model":{"provider":"openai","id":"gpt-6-luna"},"thinking":null,"readOnly":false}';

const task = { name: "spelling", message: "Fix the spelling of squirel in notes.txt.", model: "openai/gpt-6-luna" };

test("workers at either level get only the call's message and model selection, with no parent state, history, sibling or shared documents", () =>
	staging.runPromise(
		Effect.gen(function* () {
			const first = yield* launched(task, "first", 2);
			const second = yield* launched(task, "second", 3);

			const leaked = Arr.filter([...Rec.values(canaries), "PARENT HISTORY CANARY", stateFolder], (canary) =>
				Arr.some([first, second], ({ staged, message }) =>
					Str.includes(Str.trimEnd(canary))(`${staged}\n${message}`),
				),
			);

			expect({
				briefs: Arr.map([first, second], ({ staged }) => staged),
				messages: Arr.map([first, second], ({ message }) => message),
				cwds: Arr.map([first, second], ({ cwd }) => cwd),
				levels: Arr.map([first, second], ({ level }) => level),
				leaked,
			}).toEqual({
				briefs: [plainSelection, plainSelection],
				messages: [task.message, task.message],
				cwds: [repo, repo],
				levels: ["2", "3"],
				leaked: [],
			});
		}),
	));

const flagsOf = (argv: ReadonlyArray<string>) => {
	const valueOf = (flag: string) => {
		const at = argv.indexOf(flag);

		return at === -1 ? undefined : argv[at + 1];
	};

	return { model: valueOf("--model"), thinking: valueOf("--thinking"), excluded: valueOf("--exclude-tools") };
};

test.each([
	{
		name: "a worker with no thinking level anywhere stages none and passes no --thinking, so Pi uses its default",
		call: task,
		staged: plainSelection,
		flags: { model: "openai/gpt-6-luna", thinking: undefined, excluded: undefined },
	},
	{
		name: "a call's thinking level is staged and passed with --thinking",
		call: { ...task, thinking: "low" },
		staged: '{"model":{"provider":"openai","id":"gpt-6-luna"},"thinking":"low","readOnly":false}',
		flags: { model: "openai/gpt-6-luna", thinking: "low", excluded: undefined },
	},
	{
		name: "a read-only profile stages its text and restriction and drops edit and write, at the call's thinking level",
		call: {
			name: "review",
			message: "Review notes.txt.",
			instructionsFile: `${fixtures}/profiled.md`,
			thinking: "high",
		},
		staged: `{"model":{"provider":"ultra-a","id":"claude-opus-5-6"},"thinking":"high","readOnly":true,"instructions":"${body}"}`,
		flags: { model: "ultra-a/claude-opus-5-6", thinking: "high", excluded: "edit,write" },
	},
] as const)("$name", ({ call, staged, flags }) =>
	staging.runPromise(
		Effect.map(launched(call, "selected", 2), (got) => {
			expect({ staged: got.staged, flags: flagsOf(got.argv) }).toEqual({ staged, flags });
		}),
	),
);
