import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { skillFilesIn } from "#src/client/pi/index.ts";
import { firedBy, guideEvents } from "./events.ts";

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
	{ tool: "bash", argsJson: '{"command":"cat src/app.ts"}', path: undefined, fired: [] },
];

test.each(cases)("$tool $argsJson fires $fired", ({ tool, argsJson, path, fired }) => {
	expect(names(firedBy({ tool, argsJson, path }))).toEqual(fired);
});
