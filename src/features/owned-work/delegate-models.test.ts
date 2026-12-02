import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { type PiCli, piHost } from "#src/client/pi/index.ts";
import { LineageStanding, lineageFromEnv, type Standing } from "#src/features/phi/index.ts";
import { callerOf, continued, delegate, runtime, servicesIn, started } from "./brief.fixture.ts";
import { type Brief, inheritedEnv, launch } from "./child.ts";
import { modelKeyOf, modelNameOf, modelOf, modelTable } from "./models.ts";
import { Tools } from "./session/index.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const fable = "claude-fable-5-2";

const registry = [
	on("ultra-a", opus.id),
	on("ultra-b", opus.id),
	on("ent", opus.id),
	on("ultra-a", fable),
	on("ultra-b", fable),
	on("phi", "auto"),
	on("phi", "sealed"),
	on("phi", opus.id),
	on("phi", fable),
	on("openai", "gpt-6.1-sol"),
	on("openai", "gpt-6-luna"),
	on("opencode-go", "glm-5.3-flash"),
	on("elsewhere", opus.id),
];

const withoutSealed = Arr.filter(registry, ({ provider, id }) => !(provider === "phi" && id === "sealed"));

type Runs = string | { readonly model: string; readonly substituted: string };

interface Row {
	readonly from: string;
	readonly parent: Model<Api>;
	readonly lineage?: Standing;
	readonly models?: ReadonlyArray<Model<Api>>;
	readonly branch?: ReadonlyArray<Model<Api>>;
	readonly name: string;
	readonly runs: Runs;
}

const sessionRanOn = (branch: ReadonlyArray<Model<Api>>) => {
	const session = SessionManager.inMemory("/");

	for (const { provider, id } of branch) {
		session.appendModelChange(provider, id);
	}

	return session;
};

const placed = ({
	parent,
	lineage = "open",
	models = registry,
	branch = [parent],
	name,
}: Omit<Row, "from" | "runs">) => {
	const caller = {
		model: parent,
		cwd: "/",
		modelRegistry: callerOf(() => models).modelRegistry,
		sessionManager: sessionRanOn(branch),
	};

	return Effect.provideService(modelOf(caller, modelTable, modelNameOf(name)), LineageStanding, lineage);
};

const delegateModel = (row: Row) =>
	runtime.runPromise(
		placed(row).pipe(
			Effect.match({
				onFailure: (): Runs => "refused",
				onSuccess: ({ model, substitution }): Runs =>
					Option.match(substitution, {
						onNone: () => modelKeyOf(model),
						onSome: (substituted) => ({ model: modelKeyOf(model), substituted }),
					}),
			}),
		),
	);

const phiAuto = on("phi", "auto");

const onEnt = on("ent", opus.id);

const onOpenai = on("openai", "gpt-6.1-sol");

const onSealedParent = on("phi", "sealed");

const onSealed = (named: string) => ({
	model: "phi/sealed",
	substituted: `${named}, which neither phi-router nor a BAA provider carries, so this delegate runs on phi/sealed.`,
});

const divergent = onSealed("The alias `divergent` names opencode-go/glm-5.3-flash");

const heldOnSealed = (named: string) => ({
	model: "phi/sealed",
	substituted: `${named}, which no BAA provider carries, so this delegate runs on phi/sealed.`,
});

type Lineage = Pick<Row, "from" | "parent" | "lineage">;

const routingRows = (from: Lineage): ReadonlyArray<Row> =>
	Arr.map(
		[
			{ name: "judgment", runs: "phi/claude-opus-5-5" },
			{ name: "worker", runs: "phi/claude-opus-5-5" },
			{ name: "fable", runs: "phi/claude-fable-5-2" },
			{ name: "ultra-b/claude-fable-5-2", runs: "phi/claude-fable-5-2" },
			{ name: "elsewhere/claude-opus-5-5", runs: "phi/claude-opus-5-5" },
			{ name: "investigator", runs: "openai/gpt-6.1-sol" },
			{ name: "openai/gpt-6.1-sol", runs: "openai/gpt-6.1-sol" },
			{ name: "divergent", runs: divergent },
			{ name: "phi/auto", runs: "phi/auto" },
			{ name: "ent/claude-opus-5-5", runs: "ent/claude-opus-5-5" },
		],
		(row) => ({ ...from, ...row }),
	);

const heldRows = (from: Lineage): ReadonlyArray<Row> =>
	Arr.map(
		[
			{ name: "judgment", runs: "ent/claude-opus-5-5" },
			{ name: "ultra-b/claude-opus-5-5", runs: "ent/claude-opus-5-5" },
			{ name: "phi/claude-opus-5-5", runs: "ent/claude-opus-5-5" },
			{ name: "fable", runs: heldOnSealed("The alias `fable` names ultra-a/claude-fable-5-2") },
			{ name: "phi/claude-fable-5-2", runs: heldOnSealed("The model `phi/claude-fable-5-2`") },
			{ name: "phi/auto", runs: heldOnSealed("The model `phi/auto`") },
			{ name: "phi/sealed", runs: "phi/sealed" },
			{ name: "investigator", runs: "openai/gpt-6.1-sol" },
			{ name: "ent/claude-opus-5-5", runs: "ent/claude-opus-5-5" },
			{
				name: "divergent",
				runs: heldOnSealed("The alias `divergent` names opencode-go/glm-5.3-flash"),
			},
			{
				name: "opencode-go/glm-5.3-flash",
				runs: heldOnSealed("The model `opencode-go/glm-5.3-flash`"),
			},
		],
		(row) => ({ ...from, ...row }),
	);

const openRows = (from: Pick<Row, "from" | "parent" | "models">, own: string): ReadonlyArray<Row> =>
	Arr.map(
		[
			{ name: "judgment", runs: `${own}/claude-opus-5-5` },
			{ name: "worker", runs: `${own}/claude-opus-5-5` },
			{ name: "investigator", runs: "openai/gpt-6.1-sol" },
			{ name: "fable", runs: "ultra-a/claude-fable-5-2" },
			{ name: "divergent", runs: "opencode-go/glm-5.3-flash" },
			{ name: "phi/claude-opus-5-5", runs: "phi/claude-opus-5-5" },
		],
		(row) => ({ ...from, ...row }),
	);

const onUltra = on("ultra-a", opus.id);

const phiToEnt = { from: "a phi/auto root switched to ent", parent: onEnt, branch: [phiAuto, onEnt] };

const sealedToEnt = { from: "a phi/sealed root switched to ent", parent: onEnt, branch: [onSealedParent, onEnt] };

const entAndBack = {
	from: "an ent root switched to phi/auto and back to ent",
	parent: onEnt,
	branch: [onEnt, phiAuto, onEnt],
};

const onlyEnt = { from: "an ent root whose branch shows only ent", parent: onEnt, branch: [onEnt] };

const onlyUltra = { from: "an ultra-a root whose branch shows only ultra-a", parent: onUltra, branch: [onUltra] };

const switchedRows: ReadonlyArray<Row> = [
	{ ...phiToEnt, name: "judgment", runs: "phi/claude-opus-5-5" },
	{ ...phiToEnt, name: "divergent", runs: divergent },
	{ ...sealedToEnt, name: "fable", runs: heldOnSealed("The alias `fable` names ultra-a/claude-fable-5-2") },
	{ ...sealedToEnt, name: "divergent", runs: heldOnSealed("The alias `divergent` names opencode-go/glm-5.3-flash") },
	{ ...entAndBack, name: "judgment", runs: "phi/claude-opus-5-5" },
	{ ...onlyEnt, name: "divergent", runs: "opencode-go/glm-5.3-flash" },
	{ ...onlyUltra, name: "fable", runs: "ultra-a/claude-fable-5-2" },
];

const rows: ReadonlyArray<Row> = [
	...switchedRows,
	...routingRows({ from: "a routing phi/auto parent", parent: phiAuto }),
	...routingRows({ from: "a routing phi/claude-fable-5-2 parent", parent: on("phi", fable) }),
	...routingRows({ from: "an ent delegate of a routing lineage", parent: onEnt, lineage: "routing" }),
	...routingRows({ from: "an openai delegate of a routing lineage", parent: onOpenai, lineage: "routing" }),
	...heldRows({ from: "a phi/sealed parent", parent: onSealedParent }),
	...heldRows({ from: "a phi/auto delegate of a held lineage", parent: phiAuto, lineage: "held" }),
	...heldRows({ from: "an ent delegate of a held lineage", parent: onEnt, lineage: "held" }),
	...heldRows({ from: "an openai delegate of a held lineage", parent: onOpenai, lineage: "held" }),
	...openRows({ from: "an ultra-a root", parent: onUltra }, "ultra-a"),
	...openRows({ from: "an ent root", parent: onEnt }, "ent"),
	...openRows({ from: "an openai root", parent: onOpenai }, "ultra-a"),
	...openRows({ from: "an ent root whose registry lacks phi/sealed", parent: onEnt, models: withoutSealed }, "ent"),
	...openRows(
		{ from: "an openai root whose registry lacks phi/sealed", parent: onOpenai, models: withoutSealed },
		"ultra-a",
	),
];

test.each(rows)("a delegate of $from that names $name runs on $runs", (row) =>
	Effect.runPromise(
		Effect.map(
			Effect.promise(() => delegateModel(row)),
			(model) => {
				expect(model).toEqual(row.runs);
			},
		),
	),
);

type DelegateCall = Parameters<typeof delegate.execute>[1];

const calledFrom = (parent: Model<Api>, call: DelegateCall) => {
	const caller = { ...callerOf(() => registry), model: parent };

	return Effect.map(
		Effect.promise(() => delegate.execute("call", call, undefined, undefined, caller)),
		({ isError, details }) => {
			continued.splice(0);

			return { isError, details, started: Arr.map(started.splice(0), ({ brief }) => modelKeyOf(brief.model)) };
		},
	);
};

const handedTo = "call wait, or end your turn and delegate-1 wakes you";

const relaunched = (model: string) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: handedTo },
	started: [model],
});

const substitutedOn = (model: string, substituted: string) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: handedTo, substituted },
	started: [model],
});

const fresh = (model: string): DelegateCall => ({
	goal: "Cap the retries.",
	name: "scout",
	message: "Read it.",
	role: "leaf",
	model,
});

interface CallRow {
	readonly title: string;
	readonly parent: Model<Api>;
	readonly call: DelegateCall;
	readonly expect: ReturnType<typeof relaunched | typeof substitutedOn>;
}

const calls: ReadonlyArray<CallRow> = [
	{
		title: "naming deep from a phi/sealed parent starts on ent/claude-opus-5-5, a BAA provider",
		parent: onSealedParent,
		call: fresh("deep"),
		expect: relaunched("ent/claude-opus-5-5"),
	},
	{
		title: "naming deep from a routing phi/auto parent starts on phi/claude-opus-5-5",
		parent: phiAuto,
		call: fresh("deep"),
		expect: relaunched("phi/claude-opus-5-5"),
	},
	{
		title: "continuing an ultra-a/claude-opus-5-5 delegate from a phi/sealed parent starts it on ent/claude-opus-5-5",
		parent: onSealedParent,
		call: { continues: "delegate-2" },
		expect: relaunched("ent/claude-opus-5-5"),
	},
	{
		title: "continuing an opencode-go/glm-5.3-flash delegate from a routing phi/auto parent starts on phi/sealed and says so",
		parent: phiAuto,
		call: { continues: "delegate-4" },
		expect: substitutedOn(
			"phi/sealed",
			"The model `opencode-go/glm-5.3-flash`, which neither phi-router nor a BAA provider carries, so this delegate runs on phi/sealed.",
		),
	},
	{
		title: "continuing an openai/gpt-6.1-sol delegate from an ent parent starts on it",
		parent: onEnt,
		call: { continues: "delegate-3" },
		expect: relaunched("openai/gpt-6.1-sol"),
	},
	{
		title: "continuing an ultra-a/claude-opus-5-5 delegate from an ultra-b parent starts on it",
		parent: on("ultra-b", opus.id),
		call: { continues: "delegate-2" },
		expect: relaunched("ultra-a/claude-opus-5-5"),
	},
];

test.each(calls)("a delegate call $title", ({ parent, call, expect: expected }) =>
	runtime.runPromise(
		Effect.map(calledFrom(parent, call), (got) => {
			expect(got).toEqual(expected);
		}),
	),
);

const refusals = [
	{ from: "a phi/sealed root", parent: onSealedParent, name: "divergent", standing: "held", uncovered: "opencode-go" },
	{ from: "a phi/sealed root", parent: onSealedParent, name: "fable", standing: "held", uncovered: "ultra-a" },
	{
		from: "a routing phi/auto root",
		parent: phiAuto,
		name: "divergent",
		standing: "routing",
		uncovered: "opencode-go",
	},
	{
		from: "a routing phi/auto root",
		parent: phiAuto,
		name: "opencode-go/glm-5.3-flash",
		standing: "routing",
		uncovered: "opencode-go",
	},
	{
		from: "an ent delegate of a held lineage",
		parent: onEnt,
		lineage: "held",
		name: "divergent",
		standing: "held",
		uncovered: "opencode-go",
	},
	{ ...phiToEnt, name: "divergent", standing: "routing", uncovered: "opencode-go" },
] as const;

const refusalOf = (row: (typeof refusals)[number]) => Effect.flip(placed({ ...row, models: withoutSealed }));

test.each(refusals)(
	"a delegate of $from that names $name, when no carrier holds it and phi/sealed is not registered, is refused as a protected $standing lineage kept off $uncovered",
	(row) =>
		runtime.runPromise(
			Effect.map(refusalOf(row), (refusal) => {
				expect(refusal._tag).toBe("BadDelegate");
				expect(refusal.why).toContain("protected");
				expect(refusal.why).toContain(row.standing);
				expect(refusal.why).toContain(row.uncovered);
				expect(refusal.why).not.toContain("which phi-router picks");
			}),
		),
);

const envRows = [
	{
		holds: "PHI_STANDING=held",
		env: { PHI_STANDING: "held" },
		parent: onUltra,
		name: "judgment",
		runs: "ent/claude-opus-5-5",
	},
	{
		holds: "PHI_STANDING=routing",
		env: { PHI_STANDING: "routing" },
		parent: onEnt,
		name: "judgment",
		runs: "phi/claude-opus-5-5",
	},
	{
		holds: "the unknown PHI_STANDING=sealed",
		env: { PHI_STANDING: "sealed" },
		parent: onUltra,
		name: "fable",
		runs: heldOnSealed("The alias `fable` names ultra-a/claude-fable-5-2"),
	},
	{
		holds: "an empty PHI_STANDING",
		env: { PHI_STANDING: "" },
		parent: onUltra,
		name: "divergent",
		runs: heldOnSealed("The alias `divergent` names opencode-go/glm-5.3-flash"),
	},
	{
		holds: "PHI_STANDING=open",
		env: { PHI_STANDING: "open" },
		parent: onUltra,
		name: "fable",
		runs: "ultra-a/claude-fable-5-2",
	},
	{ holds: "no PHI_STANDING", env: {}, parent: onEnt, name: "divergent", runs: "opencode-go/glm-5.3-flash" },
	{
		holds: "PHI_STANDING=open",
		env: { PHI_STANDING: "open" },
		parent: onSealedParent,
		name: "divergent",
		runs: heldOnSealed("The alias `divergent` names opencode-go/glm-5.3-flash"),
	},
];

test.each(envRows)("a root on $parent.provider/$parent.id whose env holds $holds places $name on $runs", (row) =>
	Effect.runPromise(
		Effect.map(
			Effect.promise(() =>
				delegateModel({
					from: "a root",
					parent: row.parent,
					lineage: lineageFromEnv(row.env),
					name: row.name,
					runs: row.runs,
				}),
			),
			(model) => {
				expect(model).toEqual(row.runs);
			},
		),
	),
);

type Tool = typeof delegate;

const childTool = (lineage: Standing): Tool =>
	Tools.delegate(piHost(servicesIn(lineage)), ["owner", "leaf"], { cwd: "/", dir: "/d" }, modelTable, Option.none());

const unstagedCli: (typeof PiCli)["Service"] = {
	launch: () => Effect.succeed(["pi"] as const),
	unstage: () => Effect.void,
	release: Effect.void,
	adopt: () => Effect.void,
};

const launchedEnv = (brief: Brief, passEnv: Readonly<Record<string, string>>) =>
	Effect.map(
		launch(unstagedCli)({ brief, level: 2, childSession: { id: "child", cwd: "/", dir: "/d" }, passEnv }),
		({ env }) => env,
	);

const sessionOn = (model: Model<Api>, branch: ReadonlyArray<Model<Api>> = [model]) => ({
	...callerOf(() => registry),
	model,
	sessionManager: sessionRanOn(branch),
});

const startOne = (tool: Tool, caller: ReturnType<typeof sessionOn>, call: DelegateCall) =>
	Effect.gen(function* () {
		const { isError, details } = yield* Effect.promise(() =>
			tool.execute("call", call, undefined, undefined, caller),
		);

		continued.splice(0);

		const { brief } = yield* Effect.fromNullishOr(started.splice(0)[0]);

		return { shown: { isError, details, started: [modelKeyOf(brief.model)] }, brief };
	});

interface LineageRow {
	readonly title: string;
	readonly root: Model<Api>;
	readonly standing: Standing;
	readonly childCall: DelegateCall;
	readonly childStarts: ReturnType<typeof relaunched | typeof substitutedOn>;
}

const lineageRows: ReadonlyArray<LineageRow> = [
	{
		title: "a routing phi/auto root hands routing to its ent delegate, whose judgment delegate starts on phi/claude-opus-5-5",
		root: phiAuto,
		standing: "routing",
		childCall: fresh("judgment"),
		childStarts: relaunched("phi/claude-opus-5-5"),
	},
	{
		title: "a phi/sealed root hands held to its ent delegate, whose fable delegate starts on phi/sealed and says so",
		root: onSealedParent,
		standing: "held",
		childCall: fresh("fable"),
		childStarts: substitutedOn(
			"phi/sealed",
			heldOnSealed("The alias `fable` names ultra-a/claude-fable-5-2").substituted,
		),
	},
	{
		title: "a phi/sealed root hands held to its ent delegate, whose divergent delegate starts on phi/sealed and says so",
		root: onSealedParent,
		standing: "held",
		childCall: fresh("divergent"),
		childStarts: substitutedOn(
			"phi/sealed",
			heldOnSealed("The alias `divergent` names opencode-go/glm-5.3-flash").substituted,
		),
	},
	{
		title: "a delegate of a held lineage continuing an opencode-go/glm-5.3-flash delegate starts it on phi/sealed",
		root: onSealedParent,
		standing: "held",
		childCall: { continues: "delegate-4" },
		childStarts: substitutedOn("phi/sealed", heldOnSealed("The model `opencode-go/glm-5.3-flash`").substituted),
	},
];

test.each(lineageRows)("$title, and the standing passes on to the next launch", (row) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const handed = yield* startOne(delegate, sessionOn(row.root), fresh("ent/claude-opus-5-5"));
			const env = yield* launchedEnv(handed.brief, { PATH: "/bin", PHI_STANDING: "open" });

			expect(handed.shown).toEqual(relaunched("ent/claude-opus-5-5"));
			expect(env["PHI_STANDING"]).toBe(row.standing);

			const child = yield* startOne(childTool(lineageFromEnv(env)), sessionOn(onEnt), row.childCall);
			const childEnv = yield* launchedEnv(child.brief, inheritedEnv(env));

			expect(child.shown).toEqual(row.childStarts);
			expect(childEnv["PHI_STANDING"]).toBe(row.standing);
		}),
	),
);

const continuations = [
	{ from: "a routing phi/auto root", parent: phiAuto, standing: "routing" },
	{ from: "a phi/sealed root", parent: onSealedParent, standing: "held" },
] as const;

test.each(continuations)(
	"continuing a delegate from $from launches it with PHI_STANDING $standing, not the standing its first launch had",
	(row) =>
		runtime.runPromise(
			Effect.gen(function* () {
				const again = yield* startOne(delegate, sessionOn(row.parent), { continues: "delegate-3" });
				const env = yield* launchedEnv(again.brief, {});

				expect(env["PHI_STANDING"]).toBe(row.standing);
			}),
		),
);

const switchedToEnt = sessionOn(onEnt, phiToEnt.branch);

test("a phi/auto root switched to ent launches a fresh delegate with PHI_STANDING routing", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const handed = yield* startOne(delegate, switchedToEnt, fresh("ent/claude-opus-5-5"));
			const env = yield* launchedEnv(handed.brief, {});

			expect(handed.shown).toEqual(relaunched("ent/claude-opus-5-5"));
			expect(env["PHI_STANDING"]).toBe("routing");
		}),
	));

test("a phi/auto root switched to ent continues its openai delegate under routing, and that delegate's divergent delegate stays off opencode-go", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const again = yield* startOne(delegate, switchedToEnt, { continues: "delegate-3" });
			const env = yield* launchedEnv(again.brief, {});

			expect(again.shown).toEqual(relaunched("openai/gpt-6.1-sol"));
			expect(env["PHI_STANDING"]).toBe("routing");

			const child = yield* startOne(childTool(lineageFromEnv(env)), sessionOn(onOpenai), fresh("divergent"));

			expect(child.shown).toEqual(substitutedOn("phi/sealed", divergent.substituted));
		}),
	));

const sealedFable = substitutedOn(
	"phi/sealed",
	heldOnSealed("The alias `fable` names ultra-a/claude-fable-5-2").substituted,
);

test("a delegate a phi/sealed root started on ent is continued held after the root navigates its tree back before phi/sealed and picks ent, and its fable goes to phi/sealed", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const session = sessionRanOn([phiAuto]);
			const beforeSealed = session.appendMessage({ role: "user", content: "Read the intake notes.", timestamp: 1 });

			session.appendModelChange("phi", "sealed");

			const root = { ...sessionOn(onEnt), sessionManager: session };
			const first = yield* launchedEnv((yield* startOne(delegate, root, fresh("ent/claude-opus-5-5"))).brief, {});

			session.branch(beforeSealed);
			session.appendModelChange("ent", opus.id);

			const again = yield* launchedEnv((yield* startOne(delegate, root, { continues: "delegate-3" })).brief, {});
			const child = yield* startOne(childTool(lineageFromEnv(again)), sessionOn(onOpenai), fresh("fable"));

			expect([first["PHI_STANDING"], again["PHI_STANDING"], child.shown]).toEqual(["held", "held", sealedFable]);
		}),
	));
