import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";

import { scratchFolder } from "#devtools/testing/index.ts";
import { problemsOf, sizeCap } from "./hook-bundle.ts";
import { rejects, repo, workspaceOf } from "./scratch.fixture.ts";

const scratch = scratchFolder("hook-bundle-test");

const store = `${repo}/node_modules/.bun`;

const fix =
	"Move the import that reaches them into a tree-shakeable sibling module, as src/client/pi/runtime/index.ts holds pi's runtime, so agy-hook stays light. agy-hook may link only effect, @effect/platform-node, @effect/platform-node-shared, @earendil-works/pi-ai, and of @earendil-works/pi-ai only dist/utils/.";

const piAiText = `${store}/@earendil-works+pi-ai@1.8.0/node_modules/@earendil-works/pi-ai/dist/utils/text.js`;

const clean = {
	inputs: [
		`${repo}/agent/bin/cmd/agy-hook.ts`,
		`${repo}/node_modules/effect/dist/Effect.js`,
		`${store}/@effect+platform-node@4.1.2/node_modules/@effect/platform-node/dist/NodeRuntime.js`,
		`${store}/@effect+platform-node-shared@4.1.2/node_modules/@effect/platform-node-shared/dist/NodeSink.js`,
		piAiText,
	],
	size: sizeCap,
	bytecode: true,
};

test("the hook bundle check passes a bundle at the cap that links only effect, its node platform and pi-ai's utils", () => {
	expect(problemsOf(clean)).toEqual([]);
});

test("the hook bundle check names each package outside the list once and each pi-ai file outside dist/utils/", () => {
	const agent = `${store}/@earendil-works+pi-coding-agent@1.8.0/node_modules/@earendil-works/pi-coding-agent/dist`;
	const models = `${store}/@earendil-works+pi-ai@1.8.0/node_modules/@earendil-works/pi-ai/dist/models.js`;
	const yaml = `${repo}/node_modules/yaml/dist/index.js`;

	const inputs = [...clean.inputs, `${agent}/index.js`, `${agent}/core/settings.js`, models, yaml];

	expect(problemsOf({ ...clean, inputs })).toEqual([
		`agy-hook links @earendil-works/pi-coding-agent, a package outside its list, through ${agent}/index.js.`,
		`agy-hook links yaml, a package outside its list, through ${yaml}.`,
		`agy-hook links @earendil-works/pi-ai/dist/models.js, outside dist/utils/, through ${models}.`,
		fix,
	]);
});

test("the hook bundle check rejects a bundle with no bytecode file", () => {
	expect(problemsOf({ ...clean, bytecode: false })).toEqual([
		"Bun emitted no agy-hook.js.jsc bytecode file beside agy-hook.js.",
	]);
});

test("the hook bundle check rejects a bundle one byte over the cap and names both numbers", () => {
	expect(problemsOf({ ...clean, size: sizeCap + 1 })).toEqual([
		"agy-hook.js is 271001 bytes, over the cap of 271000.",
	]);
});

const linkingEntry = 'import { Type } from "typebox";\n\nconsole.log(JSON.stringify(Type.String()));\n';

test("the hook bundle gate builds agent/bin/cmd/agy-hook.ts and rejects one that links a package outside its list", () =>
	rejects({
		setup: Effect.tap(workspaceOf(`${scratch}/linked`), (dir) =>
			Effect.promise(() => Bun.write(`${dir}/agent/bin/cmd/agy-hook.ts`, linkingEntry)),
		),
		command: ["bun", `${repo}/devtools/gates/hook-bundle.ts`],
		messages: ["agy-hook links typebox, a package outside its list, through ", fix],
	}));
