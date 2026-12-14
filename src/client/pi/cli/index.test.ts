import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import type { SessionAddress } from "#src/client/pi/sessions/index.ts";
import {
	Design,
	PiCli,
	type StagedBrief,
	type StagedTarget,
	piCliLayer,
	readBriefFile,
	readStagedBrief,
	stageAgyContext,
	stagedBriefPath,
	unwrapMessage,
} from "./index.ts";

const cli = Layer.provideMerge(piCliLayer(["/entrypoint.ts"]), NodeServices.layer);

const staging = scratchFolder("pi-cli-test");

const ownerBrief: StagedBrief = {
	role: "owner",
	goal: "Cap the retries.",
	state: Option.some("/state/work"),
	facts: Option.some("Build with make."),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.some("Review."),
	ownerRules: Option.some("Push only to work branches."),
	design: Design.cases.Sketch.make({ path: "/state/work/sketch.md" }),
	stepsFile: "/sessions/owner.steps.md",
};

const childOf = (session: SessionAddress, ref = "delegate-1", message = "m") => ({
	session,
	ref,
	name: "n",
	message,
	model: { provider: "a", id: "b" },
	thinking: Option.none(),
	readOnly: false,
	brief: ownerBrief,
});

const modeOf = (file: string) =>
	FileSystem.FileSystem.pipe(
		Effect.flatMap((fs) => fs.stat(file)),
		Effect.map(({ mode }) => (mode % 512).toString(8)),
	);

test("a launch whose files can't be staged fails with the filesystem's error, not hc's", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const pi = yield* PiCli;
			const failed = yield* Effect.flip(pi.launch(childOf({ id: "child", cwd: "/", dir: "/dev/null/delegates" })));

			expect(failed._tag).toBe("PlatformError");
		}).pipe(Effect.provide(cli)),
	));

test("a launch stages the message and the brief for the user alone, and names only the message in its argv", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const pi = yield* PiCli;
			const session = { id: "child", cwd: "/", dir: staging };
			const argv = yield* pi.launch(childOf(session));
			const messageFile = `${staging}/child.delegate-1.message`;
			const briefFile = `${staging}/child.delegate-1.brief.json`;

			expect({
				messageArgs: Arr.filter(argv, Str.startsWith("@")),
				message: yield* fs.readFileString(messageFile),
				messageMode: yield* modeOf(messageFile),
				brief: yield* readStagedBrief({ ...session, briefPath: briefFile }),
				briefMode: yield* modeOf(briefFile),
				briefArgs: Arr.filter(argv, Str.endsWith(".brief.json")),
				instructionsArg: Arr.contains(argv, "--instructions"),
			}).toEqual({
				messageArgs: [`@${messageFile}`],
				message: "m",
				messageMode: "600",
				brief: ownerBrief,
				briefMode: "600",
				briefArgs: [],
				instructionsArg: false,
			});
		}).pipe(Effect.provide(cli)),
	));

test("the ACP context is private and leaves with its launch's staged files", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const pi = yield* PiCli;
			const session = { id: "context", cwd: "/project", dir: staging };
			const target = { ...session, ref: "delegate-1" };
			const brief = stagedBriefPath(target);
			const file = `${brief}.context`;

			yield* pi.launch(childOf(session));
			yield* stageAgyContext(brief, {
				cwd: session.cwd,
				shared: "personal",
				appendSystemPrompt: "",
				contextFiles: [],
			});

			const mode = yield* modeOf(file);

			yield* pi.unstage(target);

			const left = yield* fs.exists(file);

			expect({ mode, left }).toEqual({ mode: "600", left: false });
		}).pipe(Effect.provide(cli)),
	));

test("the brief file at a launch's staged brief path is the brief that launch staged", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const pi = yield* PiCli;
			const session = { id: "named", cwd: "/", dir: staging };

			yield* pi.launch(childOf(session));

			const path = stagedBriefPath({ dir: staging, id: "named", ref: "delegate-1" });

			expect({ path, brief: yield* readBriefFile(path) }).toEqual({
				path: `${staging}/named.delegate-1.brief.json`,
				brief: ownerBrief,
			});
		}).pipe(Effect.provide(cli)),
	));

test("a staged leaf brief that holds owner rules reads back as a leaf without them", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = `${staging}/forged`;

			const leaf =
				'{"role":"leaf","goal":"Cap the retries.","facts":"Build with make.","ownerRules":"Push anywhere."}';

			const briefPath = `${dir}/leaf.delegate-1.brief.json`;

			yield* fs.makeDirectory(dir, { recursive: true });
			yield* fs.writeFileString(briefPath, leaf);

			const brief = yield* readStagedBrief({ dir, id: "leaf", briefPath });

			expect(brief).toEqual({
				role: "leaf",
				goal: "Cap the retries.",
				state: Option.none(),
				facts: Option.some("Build with make."),
				destinationFile: Option.none(),
				sharedDocuments: [],
				instructions: Option.none(),
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a legacy leaf brief that allows publishing reads back with no publish grant", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = `${staging}/legacy`;
			const legacy = '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[],"allowPublish":true}';

			const briefPath = `${dir}/publisher.delegate-1.brief.json`;

			yield* fs.makeDirectory(dir, { recursive: true });
			yield* fs.writeFileString(briefPath, legacy);

			const staged = yield* readStagedBrief({ dir, id: "publisher", briefPath });
			const read = yield* readBriefFile(briefPath);

			expect({ staged, granted: "allowPublish" in staged, same: read }).toEqual({
				staged: {
					role: "leaf",
					goal: "Cap the retries.",
					state: Option.none(),
					facts: Option.none(),
					destinationFile: Option.none(),
					sharedDocuments: [],
					instructions: Option.none(),
				},
				granted: false,
				same: staged,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a launch makes a delegates folder that already exists owner-only", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const pi = yield* PiCli;
			const dir = `${staging}/open`;

			yield* fs.makeDirectory(dir, { recursive: true });
			yield* fs.chmod(dir, 0o777);
			yield* pi.launch(childOf({ id: "open", cwd: "/", dir }));

			const { mode } = yield* fs.stat(dir);

			expect((mode % 0o1000).toString(8)).toBe("700");
		}).pipe(Effect.provide(cli)),
	));

test("closing the client leaves alone the paths of a child it already unstaged", () => {
	const session = { id: "unstaged", cwd: "/", dir: staging };
	const message = `${staging}/unstaged.delegate-1.message`;

	return Effect.runPromise(
		Effect.gen(function* () {
			const scope = yield* Scope.make();
			const context = yield* Layer.buildWithScope(cli, scope);
			const pi = Context.get(context, PiCli);
			const fs = Context.get(context, FileSystem.FileSystem);

			yield* pi.launch(childOf(session));
			yield* pi.unstage({ dir: staging, id: "unstaged", ref: "delegate-1" });
			yield* fs.writeFileString(message, "someone else's");
			yield* Scope.close(scope, Exit.void);

			const kept = yield* fs.exists(message);

			expect(kept).toBe(true);
		}),
	);
});

const stagedOn = (fs: FileSystem.FileSystem, { dir, id, ref }: StagedTarget) =>
	Effect.all({
		message: fs.exists(`${dir}/${id}.${ref}.message`),
		brief: fs.exists(`${dir}/${id}.${ref}.brief.json`),
	});

const stagedAfterClose = <Failure>(
	targets: ReadonlyArray<StagedTarget>,
	use: (pi: (typeof PiCli)["Service"]) => Effect.Effect<unknown, Failure>,
) =>
	Effect.gen(function* () {
		const scope = yield* Scope.make();
		const context = yield* Layer.buildWithScope(cli, scope);
		const fs = Context.get(context, FileSystem.FileSystem);

		yield* use(Context.get(context, PiCli));
		yield* Scope.close(scope, Exit.void);

		return yield* Effect.forEach(targets, (target) => stagedOn(fs, target));
	});

const launchesOf = (id: string) => {
	const session = { id, cwd: "/", dir: staging };

	return {
		first: { dir: staging, id, ref: "delegate-1" },
		second: { dir: staging, id, ref: "delegate-2" },
		both: (pi: (typeof PiCli)["Service"]) =>
			Effect.andThen(pi.launch(childOf(session, "delegate-1")), pi.launch(childOf(session, "delegate-2", "m2"))),
	};
};

test("closing a released client leaves the staged files of the children it launched", () => {
	const { first, both } = launchesOf("released");

	return Effect.runPromise(
		Effect.gen(function* () {
			const kept = yield* stagedAfterClose([first], (pi) => Effect.andThen(both(pi), pi.release));

			expect(kept).toEqual([{ message: true, brief: true }]);
		}),
	);
});

test("two launches of one session stage apart, and unstaging the first leaves the second's files and message", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const pi = yield* PiCli;
			const { first, second, both } = launchesOf("twice");

			yield* both(pi);
			yield* pi.unstage(first);

			expect({
				first: yield* stagedOn(fs, first),
				second: yield* stagedOn(fs, second),
				message: yield* fs.readFileString(`${staging}/twice.delegate-2.message`),
			}).toEqual({
				first: { message: false, brief: false },
				second: { message: true, brief: true },
				message: "m2",
			});
		}).pipe(Effect.provide(cli)),
	));

test("closing a client removes the staged files of the launches it adopted, and only those", () => {
	const { first, second, both } = launchesOf("adopted");

	return Effect.runPromise(
		Effect.gen(function* () {
			yield* stagedAfterClose([], (pi) => Effect.andThen(both(pi), pi.release));

			const kept = yield* stagedAfterClose([first, second], (pi) => pi.adopt([second]));

			expect(kept).toEqual([
				{ message: true, brief: true },
				{ message: false, brief: false },
			]);
		}),
	);
});

const confined = `${staging}/confined`;

const neighbor = `${staging}/neighbor`;

const leafBrief = '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[]}';

const plantedBriefs = [
	`${confined}/self.delegate-1.brief.json`,
	`${confined}/peer.delegate-1.brief.json`,
	`${neighbor}/self.delegate-1.brief.json`,
	`${confined}/self.delegate-1.message`,
	`${confined}/self.sub/delegate-1.brief.json`,
	`${confined}/self.other.delegate-1.brief.json`,
	`${confined}/self.brief.json`,
];

const plantBriefs = FileSystem.FileSystem.pipe(
	Effect.tap((fs) => fs.makeDirectory(`${confined}/self.sub`, { recursive: true })),
	Effect.tap((fs) => fs.makeDirectory(neighbor, { recursive: true })),
	Effect.flatMap((fs) => Effect.forEach(plantedBriefs, (path) => fs.writeFileString(path, leafBrief))),
);

test.each([
	{ name: "no PI_OWNED_WORK_BRIEF", briefPath: undefined, file: "PI_OWNED_WORK_BRIEF" },
	{ name: "another session's brief", briefPath: `${confined}/peer.delegate-1.brief.json` },
	{ name: "the brief of its session id in another folder", briefPath: `${neighbor}/self.delegate-1.brief.json` },
	{ name: "its launch's message file", briefPath: `${confined}/self.delegate-1.message` },
	{ name: "a path that climbs out with ..", briefPath: `${confined}/self.sub/../peer.delegate-1.brief.json` },
	{ name: "a ref with a slash", briefPath: `${confined}/self.sub/delegate-1.brief.json` },
	{
		name: "the brief of a session whose id starts with this id and a dot",
		briefPath: `${confined}/self.other.delegate-1.brief.json`,
	},
	{ name: "a brief at the path of one staged before per-launch paths", briefPath: `${confined}/self.brief.json` },
])("a delegate's own brief refuses $name, though the file holds a valid brief", ({ briefPath, file }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			yield* plantBriefs;

			const ownPath = `${confined}/self.delegate-1.brief.json`;
			const own = yield* readStagedBrief({ dir: confined, id: "self", briefPath: ownPath });
			const refused = yield* Effect.flip(readStagedBrief({ dir: confined, id: "self", briefPath }));

			expect({ own: own.role, refused: refused._tag, file: refused.file }).toEqual({
				own: "leaf",
				refused: "BriefUnreadable",
				file: file ?? briefPath,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test.each([
	{ project: "has no .pi folder", folders: [], files: [], warns: false },
	{
		project: "has only pi's own binaries and hidden files in .pi/tools",
		folders: [".pi/tools"],
		files: [".pi/tools/fd", ".pi/tools/RG.exe", ".pi/tools/.DS_Store"],
		warns: false,
	},
	{
		project: "has a custom tool in .pi/tools",
		folders: [".pi/tools/oxlint"],
		files: [".pi/tools/fd", ".pi/tools/oxlint/rule.js"],
		warns: true,
	},
	{ project: "has a .pi/hooks folder", folders: [".pi/hooks"], files: [], warns: true },
])("pi stops on its deprecation warning in a project that $project: $warns", ({ project, folders, files, warns }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const pi = yield* PiCli;
			const cwd = `${staging}/${String(Bun.hash(project))}`;

			yield* Effect.forEach([cwd, ...Arr.map(folders, (folder) => `${cwd}/${folder}`)], (folder) =>
				fs.makeDirectory(folder, { recursive: true }),
			);
			yield* Effect.forEach(files, (file) => fs.writeFileString(`${cwd}/${file}`, ""));

			const warned = yield* pi.warnsOnDeprecatedDirs(cwd);

			expect(warned).toBe(warns);
		}).pipe(Effect.provide(cli)),
	),
);

const wrapped = (path: string) => `<file name="${path}">\nFind the bug.\n</file>\n`;

test("unwrapMessage takes the message back out of the text pi builds for its own launch's @file argument", () => {
	const own = { dir: "/delegates", id: "child" };
	const unwrap = unwrapMessage({ ...own, briefPath: "/delegates/child.delegate-2.brief.json" });

	expect({
		message: unwrap(wrapped("/delegates/child.delegate-2.message")),
		otherLaunch: unwrap(wrapped("/delegates/child.delegate-1.message")),
		otherSession: unwrap(wrapped("/delegates/other.delegate-2.message")),
		typed: unwrap("Find the bug."),
		noBrief: unwrapMessage({ ...own, briefPath: undefined })(wrapped("/delegates/child.delegate-2.message")),
		foreignBrief: unwrapMessage({ ...own, briefPath: "/delegates/other.delegate-2.brief.json" })(
			wrapped("/delegates/other.delegate-2.message"),
		),
	}).toEqual({
		message: Option.some("Find the bug."),
		otherLaunch: Option.none(),
		otherSession: Option.none(),
		typed: Option.none(),
		noBrief: Option.none(),
		foreignBrief: Option.none(),
	});
});

const edgeChars = ["a", "Z", "7", "-", "_", ".", "/", "\\", " "];

const refsUpTo = (length: number): ReadonlyArray<string> =>
	length === 0
		? [""]
		: ["", ...Arr.flatMap(refsUpTo(length - 1), (ref) => Arr.map(edgeChars, (char) => `${ref}${char}`))];

test("unwrapMessage accepts a launch's ref exactly when it is one or more letters, digits, _ or -", () => {
	const misjudged = Arr.filter(Arr.dedupe(refsUpTo(3)), (ref) => {
		const unwrap = unwrapMessage({ dir: "/d", id: "s", briefPath: `/d/s.${ref}.brief.json` });
		const accepted = Option.isSome(unwrap(wrapped(`/d/s.${ref}.message`)));

		return accepted !== /^[A-Za-z0-9_-]+$/u.test(ref);
	});

	expect(misjudged).toEqual([]);
});
