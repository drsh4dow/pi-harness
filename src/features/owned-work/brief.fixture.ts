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

import { fakeGh, noMeters } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { Design, piHost } from "#src/client/pi/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import type { DelegateParams } from "./brief/index.ts";
import type { ChildRole } from "./child.ts";
import { Ledger, continueMessage } from "./ledger/index.ts";
import { type ModelTable, modelKeyOf } from "./models.ts";
import { Tools } from "./session/index.ts";
import { type Brief, type ContinueRequest, type Handle, StartRequest, UnknownRef, WorkRef } from "./work.ts";

const luna = getBuiltinModel("openai", "gpt-6-luna");

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

export const proxied = { ...luna, provider: "proxy/openai" };

export const fixtures = `${Bun.env["TMPDIR"] ?? "/tmp"}/owned-work-tools-test-${String(process.pid)}`;

export const body = "Read it cold.";

const instructionFiles = {
	plain: body,
	profiled: `---\nmodel: deep\nthinking: medium\nreadonly: true\nrole: leaf\n---\n${body}`,
	owned: `---\nrole: owner\n---\n${body}`,
	ruler: `---\nrole: root\n---\n${body}`,
	slow: `---\nthinking: medium\n---\n${body}`,
	eager: `---\nthinking: high\n---\n${body}`,
	misspelt: `---\nread-only: true\n---\n${body}`,
	loud: `---\nthinking: loud\n---\n${body}`,
	heated: `---\nthinking: xhigh\n---\n${body}`,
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

export const table: ModelTable = {
	aliases: {
		deep: { provider: "anthropic", id: "claude-opus-5-5", thinking: "high", use: "work that needs taste" },
		quick: { provider: "openai", id: "gpt-6-luna", thinking: "high", use: "mechanical scouting" },
		mechanical: { provider: "openai", id: "gpt-6-luna", thinking: "medium", use: "low-effort sweeps" },
		gone: { provider: "anthropic", id: "nope", thinking: "high", use: "nothing" },
	},
	panel: ["deep", "proxy/openai/gpt-6-luna"],
};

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

const leafOn = (provider: string, id: string) => ({ role: "leaf" as const, model: { provider, id } });

const settledOn = new Map<string, Pick<Brief, "role" | "model">>([
	["delegate-1", leafOn("openai", "gpt-6-luna")],
	["delegate-2", leafOn("ultra-a", "claude-opus-5-5")],
	["delegate-3", leafOn("antigravity", "gemini-4-neon")],
	["delegate-4", { role: "owner", model: { provider: "google-ai-ultra", id: "gemini-4-neon" } }],
	["delegate-5", { role: "owner", model: { provider: "antigravity", id: "gemini-4-neon" } }],
]);

const briefOn = ({ role, model }: Pick<Brief, "role" | "model">, message: string): Brief => {
	const common = {
		name: "scout",
		model,
		message,
		goal: "Cap the retries.",
		readOnly: false,
		thinking: Option.none(),
		state: Option.none(),
		facts: Option.none(),
		destinationFile: Option.none(),
		sharedDocuments: [],
		instructions: Option.none(),
	};

	if (role === "owner") {
		return { ...common, role, ownerRules: Option.none(), design: Design.cases.Yours.make({}) };
	}

	return { ...common, role };
};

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
					brief: briefOn(
						settled,
						Option.getOrElse(request.message, () => continueMessage),
					),
					childSession: { id: request.ref, cwd: "/", dir: "/d" },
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
	fakeGh,
	noMeters,
);

export const runtime = ManagedRuntime.make(services);

export const host = piHost(services);

const delegateStarting = (roles: ReadonlyArray<ChildRole>) =>
	Tools.delegate(host, roles, { dir: "/d" }, table, Option.none());

export const delegate = delegateStarting(["owner", "leaf"]);

export const callerOf = (
	getAll: () => ReadonlyArray<Model<Api>> = () => [luna, opus, proxied],
): Parameters<typeof delegate.execute>[4] => {
	const caller = {
		cwd: `${fixtures}/work`,
		model: opus,
		thinkingLevel: "low",
		modelRegistry: {
			getAll: () => [...getAll()],
			getApiKeyForProvider: (provider: string) =>
				Promise.resolve(Arr.some(getAll(), (model) => model.provider === provider) ? provider : undefined),
			hasConfiguredAuth: (model: Model<Api>) => Arr.some(getAll(), ({ provider }) => provider === model.provider),
		},
		sessionManager: { getBranch: () => [], getSessionId: () => "parent" },
	};

	return caller;
};

interface Shown {
	readonly name: string;
	readonly role: ChildRole;
	readonly model: string;
	readonly thinking: string | undefined;
	readonly readOnly: boolean;
	readonly instructions: { readonly file: string; readonly text: string } | undefined;
	readonly design: Design | undefined;
	readonly cwd: string;
}

const plainStart: Shown = {
	name: "m",
	role: "leaf",
	model: "openai/gpt-6-luna",
	thinking: "high",
	readOnly: false,
	instructions: undefined,
	design: undefined,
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

export const goal = "Cap the retries.";

export interface BriefRow {
	readonly name: string;
	readonly call: Static<DelegateParams>;
	readonly caller?: Partial<ReturnType<typeof callerOf>>;
	readonly roles?: ReadonlyArray<ChildRole>;
	readonly expect: ReturnType<typeof handed> | ReturnType<typeof refused>;
}

export const runBriefRow = (row: BriefRow) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const caller = { ...callerOf(), ...row.caller };
			const tool = delegateStarting(row.roles ?? ["owner", "leaf"]);

			const { isError, details } = yield* Effect.promise(() =>
				tool.execute("call", { goal, ...row.call }, undefined, undefined, caller),
			);

			const shown = Arr.map(started.splice(0), ({ brief, cwd }) => ({
				name: brief.name,
				role: brief.role,
				model: modelKeyOf(brief.model),
				thinking: Option.getOrUndefined(brief.thinking),
				readOnly: brief.readOnly,
				instructions: Option.getOrUndefined(brief.instructions),
				design: brief.role === "owner" ? brief.design : undefined,
				cwd,
			}));

			expect({ isError, details, started: shown }).toEqual(row.expect);
		}),
	);
