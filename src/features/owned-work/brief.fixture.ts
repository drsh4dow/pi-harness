import { beforeAll, expect } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Struct from "effect/Struct";
import type { Static } from "typebox";

import { noMeters } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import type { DelegateParams } from "./brief/index.ts";
import { Ledger, continueMessage } from "./ledger/index.ts";
import { modelKeyOf } from "./models.ts";
import { Tools } from "./session/index.ts";
import { type Brief, type ContinueRequest, type Handle, StartRequest, UnknownRef, WorkRef } from "./work.ts";

const luna = getBuiltinModel("openai", "gpt-6-luna");

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

export const proxied = { ...luna, provider: "proxy/openai" };

const parentModel = on("ultra-a", opus.id);

const registry = [luna, proxied, parentModel, on("ultra-a", "claude-fable-5-2"), on("openai-codex", "gpt-6.3-astra")];

export const fixtures = `${Bun.env["TMPDIR"] ?? "/tmp"}/owned-work-tools-test-${String(process.pid)}`;

export const body = "Read it cold.";

const instructionFiles = {
	plain: body,
	profiled: `---\nmodel: opus\nthinking: medium\nreadonly: true\n---\n${body}`,
	slow: `---\nthinking: medium\n---\n${body}`,
	heated: `---\nthinking: xhigh\n---\n${body}`,
	retired: `---\nmodel: lead\n---\n${body}`,
	leaf: `---\nrole: leaf\n---\n${body}`,
	worker: `---\nrole: worker\n---\n${body}`,
	misspelt: `---\nread-only: true\n---\n${body}`,
	loud: `---\nthinking: loud\n---\n${body}`,
	unclosed: `---\nreadonly: true\n\n${body}`,
	late: `\n---\nreadonly: true\n---\n${body}`,
};

const writeInstructions = (name: keyof typeof instructionFiles) =>
	Effect.promise(() => Bun.write(`${fixtures}/${name}.md`, instructionFiles[name]));

const writeFixtures = Effect.andThen(
	Effect.promise(() => Bun.$`mkdir -p ${fixtures}/work && ln -sfn work ${fixtures}/link`.quiet()),
	Effect.forEach(Struct.keys(instructionFiles), writeInstructions, { concurrency: "unbounded" }),
);

beforeAll(() => Effect.runPromise(writeFixtures));

interface Started {
	readonly brief: Brief;
	readonly cwd: string;
	readonly session: string;
}

export const started: Array<Started> = [];

export const continued: Array<ContinueRequest> = [];

const handle: Handle = {
	ref: WorkRef("delegate-1"),
	kind: "delegate",
	terminal: Option.none(),
	group: Option.none(),
	ready: Option.none(),
};

interface Settled {
	readonly brief: Omit<Brief, "message">;
	readonly cwd: string;
}

const plainOn = (provider: string, id: string): Settled => ({
	brief: {
		name: "scout",
		model: { provider, id },
		thinking: Option.none(),
		readOnly: false,
		instructions: Option.none(),
	},
	cwd: "/",
});

export const reviewerCwd = "/work/review";

const settledOn = new Map<string, Settled>([
	["delegate-1", plainOn("openai", "gpt-6-luna")],
	[
		"delegate-2",
		{
			brief: {
				name: "reviewer",
				model: { provider: "ultra-a", id: "claude-opus-5-5" },
				thinking: Option.some("low"),
				readOnly: true,
				instructions: Option.some({ file: "/profiles/reviewer.md", text: body }),
			},
			cwd: reviewerCwd,
		},
	],
	["delegate-3", plainOn("antigravity", "gemini-4-neon")],
	["delegate-4", plainOn("google-ai-ultra", "gemini-4-neon")],
	["delegate-5", plainOn("anthropic", "claude-retired")],
	[
		"delegate-6",
		{
			brief: {
				name: "runner",
				model: { provider: "ultra-a", id: "claude-fable-5-2" },
				thinking: Option.some("high"),
				readOnly: false,
				instructions: Option.none(),
			},
			cwd: "/",
		},
	],
]);

const ledger = Layer.mock(Ledger)({
	start: (request) =>
		Effect.sync(() => {
			if (StartRequest.$is("Delegate")(request)) {
				started.push({ brief: request.brief, cwd: request.childSession.cwd, session: request.childSession.id });
			}

			return handle;
		}),
	continuation: (request) =>
		Effect.mapBoth(Effect.fromNullishOr(settledOn.get(request.ref)), {
			onFailure: () => UnknownRef.make({ ref: request.ref }),
			onSuccess: (settled) => {
				continued.push(request);

				return StartRequest.Delegate({
					brief: { ...settled.brief, message: Option.getOrElse(request.message, () => continueMessage) },
					childSession: { id: request.ref, cwd: settled.cwd, dir: "/d" },
					group: request.group,
				});
			},
		}),
});

const home = ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: fixtures }));

export const services = Layer.mergeAll(
	briefSourcesLayer.pipe(Layer.merge(sourceStampLayer), Layer.provideMerge(NodeServices.layer)),
	ledger,
	home,
	noMeters,
);

export const runtime = ManagedRuntime.make(services);

const host = piHost(services);

export const delegate = Tools.delegate(host, { dir: "/d" });

export type Caller = Parameters<typeof delegate.execute>[4];

export const callerOf = (getAll: () => ReadonlyArray<Model<Api>> = () => registry): Caller => ({
	cwd: `${fixtures}/work`,
	model: parentModel,
	modelRegistry: {
		getAll: () => [...getAll()],
		getApiKeyForProvider: (provider: string) =>
			Promise.resolve(Arr.some(getAll(), (model) => model.provider === provider) ? provider : undefined),
		hasConfiguredAuth: (model: Model<Api>) => Arr.some(getAll(), ({ provider }) => provider === model.provider),
	},
});

interface Shown {
	readonly name: string;
	readonly model: string;
	readonly thinking: string | undefined;
	readonly readOnly: boolean;
	readonly instructions: { readonly file: string; readonly text: string } | undefined;
	readonly cwd: string;
}

export const shownOf = ({ brief, cwd }: Started): Shown => ({
	name: brief.name,
	model: modelKeyOf(brief.model),
	thinking: Option.getOrUndefined(brief.thinking),
	readOnly: brief.readOnly,
	instructions: Option.getOrUndefined(brief.instructions),
	cwd,
});

const plainStart: Shown = {
	name: "m",
	model: "openai/gpt-6-luna",
	thinking: undefined,
	readOnly: false,
	instructions: undefined,
	cwd: `${fixtures}/work`,
};

export const handed = (start: Partial<Shown> = {}) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: "call wait, or end your turn and delegate-1 wakes you" },
	started: [{ ...plainStart, ...start }],
});

export const refused = (message: string) => ({
	isError: true,
	details: { error: "BadDelegate", message },
	started: [],
});

export interface BriefRow {
	readonly name: string;
	readonly call: Static<DelegateParams>;
	readonly caller?: Partial<Caller>;
	readonly expect: ReturnType<typeof handed> | ReturnType<typeof refused>;
}

export const runBriefRow = (row: BriefRow) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const caller = { ...callerOf(), ...row.caller };

			const { isError, details } = yield* Effect.promise(() =>
				delegate.execute("call", row.call, undefined, undefined, caller),
			);

			continued.splice(0);

			expect({ isError, details, started: Arr.map(started.splice(0), shownOf) }).toEqual(row.expect);
		}),
	);
