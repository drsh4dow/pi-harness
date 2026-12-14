import { afterAll, beforeAll, expect, test } from "bun:test";

import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import type { Static } from "typebox";

import { scratchFolder } from "#devtools/testing/index.ts";
import { Design, PiCli, piCliLayer, readStagedBrief } from "#src/client/pi/index.ts";
import { callerOf, delegate, host, runtime, started, table } from "#src/features/owned-work/brief.fixture.ts";
import { launch } from "#src/features/owned-work/child.ts";
import { Tools } from "#src/features/owned-work/session/index.ts";
import type { Brief } from "#src/features/owned-work/work.ts";
import { entryKind } from "#src/features/state-folder/index.ts";
import type { DelegateParams } from "./brief.ts";

const root = scratchFolder("owned-work-brief-work-test");

const staging = piCliLayer([]).pipe(Layer.provideMerge(NodeServices.layer), ManagedRuntime.make);

const goal = "Cap the retries.";

const facts = "Build with make.";

const ownerRules = "Push only to work branches.";

const stateFolder = `${root}/state`;

const otherFolder = `${root}/other`;

beforeAll(() =>
	Promise.all([
		Bun.write(`${stateFolder}/facts.md`, `${facts}\n`),
		Bun.write(`${otherFolder}/facts.md`, "Other facts.\n"),
		Bun.write(`${stateFolder}/owner.md`, `${ownerRules}\n`),
		Bun.write(`${root}/sketch.md`, "## Dispute resolution\n\n## Synthesis decision\n"),
	]),
);

afterAll(() => staging.dispose());

const Refusal = Schema.Struct({ message: Schema.String });

const startedBy = (tool: typeof delegate, call: Static<DelegateParams>, caller = callerOf()) =>
	Effect.map(
		Effect.promise(() => tool.execute("call", call, undefined, undefined, caller)),
		() => Arr.map(started.splice(0), ({ brief }) => brief),
	);

const workOf = (brief: Brief) => Struct.pick(brief, ["role", "goal", "state", "facts", "ownerRules"]);

const leafCall = { name: "m", message: "m", role: "leaf", model: "quick" } as const;

test("a root's call that names no goal is a tool error that names the goal field, and starts nothing", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const { isError, details } = yield* Effect.promise(() =>
				delegate.execute("call", leafCall, undefined, undefined, callerOf()),
			);

			const { message } = yield* Schema.decodeUnknownEffect(Refusal)(details);

			expect({ isError, started: started.splice(0), names: Str.includes("`goal`")(message) }).toEqual({
				isError: true,
				started: [],
				names: true,
			});
		}),
	));

test("a leaf gets the state folder's project facts and no owner rules, and an owner gets both", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const leaf = yield* startedBy(delegate, { ...leafCall, goal, state: stateFolder });

			const owner = yield* startedBy(delegate, {
				...leafCall,
				role: "owner",
				design: "yours",
				goal,
				state: stateFolder,
			});

			expect(Arr.map([...leaf, ...owner], workOf)).toEqual([
				{ role: "leaf", goal, state: Option.some(stateFolder), facts: Option.some(`${facts}\n`) },
				{
					role: "owner",
					goal,
					state: Option.some(stateFolder),
					facts: Option.some(`${facts}\n`),
					ownerRules: Option.some(`${ownerRules}\n`),
				},
			]);
		}),
	));

test("a call that names no state folder takes the one the caller's session last wrote to, and reads its facts", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const labelled = `${root}/labelled`;
			const session = SessionManager.inMemory();

			yield* fs.makeDirectory(labelled, { recursive: true });
			yield* fs.writeFileString(`${labelled}/facts.md`, "Labelled facts.");
			session.appendCustomEntry(entryKind, { folder: labelled });

			const briefs = yield* startedBy(delegate, { ...leafCall, goal }, { ...callerOf(), sessionManager: session });

			expect(Arr.map(briefs, workOf)).toEqual([
				{ role: "leaf", goal, state: Option.some(labelled), facts: Option.some("Labelled facts.") },
			]);
		}),
	));

test("each call reads the state folder's facts afresh, so an edit reaches the next delegate", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = `${root}/edited`;
			const call = { ...leafCall, goal, state: folder };

			yield* fs.makeDirectory(folder, { recursive: true });
			yield* fs.writeFileString(`${folder}/facts.md`, "Old facts.");

			const before = yield* startedBy(delegate, call);

			yield* fs.writeFileString(`${folder}/facts.md`, "New facts.");

			const after = yield* startedBy(delegate, call);

			expect(Arr.map([...before, ...after], ({ facts: read }) => read)).toEqual([
				Option.some("Old facts."),
				Option.some("New facts."),
			]);
		}),
	));

const delegatesFolder = `${root}/delegates`;

interface Own {
	readonly dir: string;
	readonly id: string;
	readonly briefPath: string | undefined;
}

const ownerTool = (own: Own) => Tools.delegate(host, ["owner", "leaf"], { dir: "/d" }, table, Option.some(own));

const readOwn = ({ dir, id, briefPath }: Own) => readStagedBrief({ dir, id }, briefPath);

const stagedAs = (id: string, level: number) => (briefs: ReadonlyArray<Brief>) =>
	Effect.gen(function* () {
		const pi = yield* PiCli;
		const brief = yield* Effect.fromOption(Arr.head(briefs));
		const childSession = { id, cwd: "/", dir: delegatesFolder };

		yield* launch(pi)({ brief, level, childSession, ref: "delegate-1", passEnv: {} });

		return { dir: delegatesFolder, id, briefPath: `${delegatesFolder}/${id}.delegate-1.brief.json` };
	});

test("an owner's staged brief carries the root's goal, state folder, owner rules and design, and its leaf inherits the goal and state folder unless it names its own", () =>
	staging.runPromise(
		Effect.gen(function* () {
			const owner = yield* Effect.flatMap(
				startedBy(delegate, { ...leafCall, role: "owner", design: `${root}/sketch.md`, goal, state: stateFolder }),
				stagedAs("owner", 2),
			);

			const leafRead = (call: Static<DelegateParams>, id: string) =>
				startedBy(ownerTool(owner), call).pipe(Effect.flatMap(stagedAs(id, 3)), Effect.flatMap(readOwn));

			const ownerStaged = yield* readOwn(owner);
			const inherited = yield* leafRead(leafCall, "inherits");
			const overridden = yield* leafRead({ ...leafCall, goal: "Cap the retries at three." }, "overrides");
			const moved = yield* leafRead({ ...leafCall, state: otherFolder }, "moves");
			const noWorkFiles = { destinationFile: Option.none(), sharedDocuments: [] };
			const work = { ...noWorkFiles, state: Option.some(stateFolder), facts: Option.some(`${facts}\n`) };

			expect([ownerStaged, inherited, overridden, moved]).toEqual([
				{
					...work,
					role: "owner",
					goal,
					ownerRules: Option.some(`${ownerRules}\n`),
					design: Design.cases.Sketch.make({ path: `${root}/sketch.md` }),
					stepsFile: `${owner.dir}/${owner.id}.steps.md`,
					instructions: Option.none(),
				},
				{ ...work, role: "leaf", goal, instructions: Option.none() },
				{ ...work, role: "leaf", goal: "Cap the retries at three.", instructions: Option.none() },
				{
					...noWorkFiles,
					role: "leaf",
					goal,
					state: Option.some(otherFolder),
					facts: Option.some("Other facts.\n"),
					instructions: Option.none(),
				},
			]);
		}),
	));

test("a verifier's staged brief names the pull request and the head its parent pinned", () =>
	staging.runPromise(
		Effect.gen(function* () {
			const staged = yield* startedBy(delegate, { ...leafCall, goal, reviews: "7" }).pipe(
				Effect.flatMap(stagedAs("verifier", 2)),
				Effect.flatMap(readOwn),
			);

			expect(staged).toMatchObject({
				role: "leaf",
				review: { pr: "o/r#7", head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
			});
		}),
	));

const stagedFor = (call: Static<DelegateParams>, id: string) =>
	startedBy(delegate, call).pipe(Effect.flatMap(stagedAs(id, 2)), Effect.flatMap(readOwn));

test("the delegate tool offers no allowPublish, and a leaf whose call still sends it stages no publish grant", () =>
	staging.runPromise(
		Effect.gen(function* () {
			const legacyCall: Static<DelegateParams> & { readonly allowPublish: boolean } = {
				...leafCall,
				goal,
				allowPublish: true,
			};

			const legacy = yield* stagedFor(legacyCall, "legacy");

			expect({
				offered: "allowPublish" in delegate.parameters.properties,
				staged: "allowPublish" in legacy,
				role: legacy.role,
			}).toEqual({ offered: false, staged: false, role: "leaf" });
		}),
	));

test.each([
	{
		name: "cannot be read",
		briefPath: `${delegatesFolder}/unstaged.delegate-1.brief.json`,
		why: `${delegatesFolder}/unstaged.delegate-1.brief.json: NotFound`,
	},
	{
		name: "is not named in PI_OWNED_WORK_BRIEF",
		briefPath: undefined,
		why: `PI_OWNED_WORK_BRIEF: not ${delegatesFolder}/unstaged.<ref>.brief.json`,
	},
])("a delegate whose own brief $name refuses to start one, naming the file", ({ briefPath, why }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const tool = ownerTool({ dir: delegatesFolder, id: "unstaged", briefPath });

			const { isError, details } = yield* Effect.promise(() =>
				tool.execute("call", leafCall, undefined, undefined, callerOf()),
			);

			expect({ isError, details, started: started.splice(0) }).toEqual({
				isError: true,
				details: { error: "BadDelegate", message: `cannot read your own brief ${why}` },
				started: [],
			});
		}),
	),
);
