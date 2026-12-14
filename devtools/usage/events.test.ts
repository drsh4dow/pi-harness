import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { skillFilesIn } from "#src/client/pi/index.ts";
import { callOf, firedBy, firedByDelegates, guideEvents } from "./events.ts";

test("event hit rates cover only skills the usage report can detect", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const root = `${import.meta.dirname}/../..`;
			const files = yield* Effect.forEach([`${root}/agent/skills`, `${root}/src/features/web`], skillFilesIn);
			const names = new Set(Arr.map(Arr.flatten(files), ({ name }) => name));

			expect(Arr.filter(guideEvents, ({ guide }) => !names.has(guide))).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const names = (events: ReadonlyArray<{ readonly name: string }>) => Arr.map(events, ({ name }) => name);

const cases = [
	{
		tool: "bash",
		argsJson: String.raw`{"command":"git -C /repo commit -m \"x\""}`,
		path: undefined,
		fired: ["git commit"],
	},
	{ tool: "read", argsJson: '{"path":"notes/git commit.md"}', path: "notes/git commit.md", fired: [] },
	{ tool: "bash", argsJson: '{"command":"gh issue create --title t"}', path: undefined, fired: ["create a ticket"] },
	{ tool: "write", argsJson: "{}", path: "src/app.test.ts", fired: [] },
	{ tool: "edit", argsJson: "{}", path: "src/contest.md", fired: [] },
	{
		tool: "codemode",
		argsJson: String.raw`{"code":"await tools.bash({command: \"git commit -m x\"})"}`,
		path: undefined,
		fired: ["git commit"],
	},
	{ tool: "write", argsJson: "{}", path: "db/migrations/0001_init.sql", fired: ["edit a migration or schema"] },
	{
		tool: "codemode",
		argsJson: String.raw`{"code":"await tools.edit({ \"path\": \"/repo/GLOSSARY.md\", edits: [] })"}`,
		path: undefined,
		fired: ["edit GLOSSARY"],
	},
	{ tool: "bash", argsJson: '{"command":"cat src/app.ts"}', path: undefined, fired: [] },
];

test.each(cases)("$tool $argsJson fires $fired", ({ tool, argsJson, path, fired }) => {
	expect(names(firedBy({ tool, argsJson, path }))).toEqual(fired);
});

const media = "local media in a PR or issue";

const mediaCases = [
	{
		what: "a README write with a local image",
		tool: "write",
		args: { path: "README.md", content: "# App\n\n![shot](docs/shot.png)\n" },
		fired: [],
	},
	{
		what: "a README edit with a local image",
		tool: "edit",
		args: { path: "README.md", edits: [{ oldText: "x", newText: '<img src="docs/demo.gif">' }] },
		fired: [],
	},
	{
		what: "a PR with a remote image",
		tool: "bash",
		args: { command: 'gh pr create --body "![demo](https://x.test/demo.png)"' },
		fired: [],
	},
	{
		what: "a PR comment with a user-attachments image",
		tool: "bash",
		args: { command: 'gh pr comment 3 --body "![demo](https://github.com/user-attachments/assets/abc)"' },
		fired: [],
	},
	{
		what: "a PR with a local png",
		tool: "bash",
		args: { command: 'gh pr create --body "![shot](./shot.png)"' },
		fired: [media],
	},
	{
		what: "an issue comment with a local mp4",
		tool: "bash",
		args: { command: String.raw`gh issue comment 7 --body "<video src=\"/tmp/demo.mp4\">"` },
		fired: [media],
	},
	{
		what: "a PR edit with a local webp img",
		tool: "bash",
		args: { command: 'gh pr edit 3 --body \'<img alt="x" src="shots/a.WEBP">\'' },
		fired: [media],
	},
	{
		what: "an issue with a local mov from codemode",
		tool: "codemode",
		args: { code: String.raw`await tools.bash({ command: "gh issue create --body \"![a](a.mov)\"" })` },
		fired: ["create a ticket", media],
	},
];

test.each(mediaCases)("$what fires $fired", ({ tool, args, fired }) => {
	const each = callOf({ tool, args });

	expect(names(firedBy(each))).toEqual(fired);
});

const leaf = (group: string) => ({ role: "leaf", group, continues: false });

const audit = leaf("audit");

test("three leaves in a historical group fire the swarm event", () => {
	expect(names(firedByDelegates([audit, audit, audit]))).toEqual(["group of 3+ workers"]);
});

test("leaves spread over two groups, owners, or continuations do not fire the swarm event", () => {
	const owner = { role: "owner", group: "audit", continues: false };
	const again = { role: "leaf", group: "audit", continues: true };

	expect(
		Arr.map(
			[
				[audit, audit, leaf("review")],
				[audit, audit, owner],
				[audit, audit, again],
			],
			(calls) => names(firedByDelegates(calls)),
		),
	).toEqual([[], [], []]);
});
