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
	piCliLayer,
	readBriefFile,
	readStagedBrief,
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

const childOf = (session: SessionAddress) => ({
	session,
	name: "n",
	message: "m",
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
			const messageFile = `${staging}/child.message`;

			expect({
				messageArgs: Arr.filter(argv, Str.startsWith("@")),
				message: yield* fs.readFileString(messageFile),
				messageMode: yield* modeOf(messageFile),
				brief: yield* readStagedBrief(session),
				briefMode: yield* modeOf(`${staging}/child.brief.json`),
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

test("the brief file at a session's staged brief path is the brief its launch staged", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const pi = yield* PiCli;
			const session = { id: "named", cwd: "/", dir: staging };

			yield* pi.launch(childOf(session));

			const path = stagedBriefPath(session);

			expect({ path, brief: yield* readBriefFile(path) }).toEqual({
				path: `${staging}/named.brief.json`,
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

			yield* fs.makeDirectory(dir, { recursive: true });
			yield* fs.writeFileString(`${dir}/leaf.brief.json`, leaf);

			const brief = yield* readStagedBrief({ dir, id: "leaf" });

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

			yield* fs.makeDirectory(dir, { recursive: true });
			yield* fs.writeFileString(`${dir}/publisher.brief.json`, legacy);

			const staged = yield* readStagedBrief({ dir, id: "publisher" });
			const read = yield* readBriefFile(`${dir}/publisher.brief.json`);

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
	const message = `${staging}/unstaged.message`;

	return Effect.runPromise(
		Effect.gen(function* () {
			const scope = yield* Scope.make();
			const context = yield* Layer.buildWithScope(cli, scope);
			const pi = Context.get(context, PiCli);
			const fs = Context.get(context, FileSystem.FileSystem);

			yield* pi.launch(childOf(session));
			yield* pi.unstage(session);
			yield* fs.writeFileString(message, "someone else's");
			yield* Scope.close(scope, Exit.void);

			const kept = yield* fs.exists(message);

			expect(kept).toBe(true);
		}),
	);
});

const stagedAfterClose = <Failure>(
	session: SessionAddress,
	use: (pi: (typeof PiCli)["Service"]) => Effect.Effect<unknown, Failure>,
) =>
	Effect.gen(function* () {
		const scope = yield* Scope.make();
		const context = yield* Layer.buildWithScope(cli, scope);
		const fs = Context.get(context, FileSystem.FileSystem);

		yield* use(Context.get(context, PiCli));
		yield* Scope.close(scope, Exit.void);

		return {
			message: yield* fs.exists(`${session.dir}/${session.id}.message`),
			brief: yield* fs.exists(`${session.dir}/${session.id}.brief.json`),
		};
	});

test("closing a released client leaves the staged files of the children it launched", () => {
	const session = { id: "released", cwd: "/", dir: staging };

	return Effect.runPromise(
		Effect.gen(function* () {
			const kept = yield* stagedAfterClose(session, (pi) => Effect.andThen(pi.launch(childOf(session)), pi.release));

			expect(kept).toEqual({ message: true, brief: true });
		}),
	);
});

test("closing a client removes the staged files of the children it adopted", () => {
	const session = { id: "adopted", cwd: "/", dir: staging };

	return Effect.runPromise(
		Effect.gen(function* () {
			yield* stagedAfterClose(session, (pi) => Effect.andThen(pi.launch(childOf(session)), pi.release));

			const kept = yield* stagedAfterClose(session, (pi) => pi.adopt([session]));

			expect(kept).toEqual({ message: false, brief: false });
		}),
	);
});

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

test("unwrapMessage takes the message back out of the text pi builds for its @file argument", () => {
	const unwrap = unwrapMessage({ dir: "/delegates", id: "child" });

	expect({
		message: unwrap('<file name="/delegates/child.message">\nFind the bug.\n</file>\n'),
		other: unwrap('<file name="/delegates/other.message">\nFind the bug.\n</file>\n'),
		typed: unwrap("Find the bug."),
	}).toEqual({ message: Option.some("Find the bug."), other: Option.none(), typed: Option.none() });
});
