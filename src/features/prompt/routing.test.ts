import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Record from "effect/Record";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import { collisions, corpusOf, rank, routingFailures, shippedSkills, triggerCases } from "./routing.fixture.ts";

const listedSkills = () => Arr.filter(shippedSkills().skills, (skill) => !skill.disableModelInvocation);

test("a prompt ranks the skill whose name and description share its words first", () => {
	const corpus = corpusOf([
		{ name: "release-notes", description: "Write release notes. Use when shipping a version." },
		{ name: "flaky-tests", description: "Find flaky tests. Use when a test fails only sometimes." },
	]);

	const order = Arr.map(rank({ prompt: "this test fails only sometimes", corpus }), ({ name }) => name);

	expect(order).toEqual(["flaky-tests", "release-notes"]);
});

test("a trigger fails when its skill falls outside its top K, 3 unless set, or shares no word, takes a prompt it must lose, or outranks the prompt's owner", () => {
	const prompt = "apple banana cherry date";
	const quoted = `"${prompt}"`;

	const corpus = corpusOf([
		{ name: "k1", description: "apple banana cherry date" },
		{ name: "k2", description: "apple banana cherry" },
		{ name: "k3", description: "apple banana" },
		{ name: "k4", description: "apple" },
		{ name: "k5", description: "zebra" },
	]);

	const triggers = {
		k1: { positive: [], negative: [{ prompt }] },
		k2: { positive: [], negative: [{ prompt, owner: "k1" }] },
		k3: { positive: [{ prompt }], negative: [{ prompt, owner: "k4" }] },
		k4: { positive: [{ prompt }, { prompt, topK: 4 }], negative: [] },
		k5: { positive: [{ prompt, topK: 5 }], negative: [] },
	};

	expect(routingFailures({ corpus, triggers })).toEqual([
		`k1 ranks first for ${quoted}, which is not its prompt`,
		`k4 does not outrank k3 for ${quoted}`,
		`k4 is not in the top 3 for ${quoted}; top: k1, k2, k3`,
		`k5 is not in the top 5 for ${quoted}; top: k1, k2, k3`,
	]);
});

const closePairs = [
	["create-formal-verification-skill", "create-verification-skill"],
	["create-formal-verification-skill", "maintain-formal-verification-skill"],
	["create-verification-skill", "maintain-formal-verification-skill"],
	["writing-good-tickets", "to-tickets"],
	["how", "why"],
	["writing-for-agents", "agent-browser"],
	["control-cli", "control-ui"],
	["technical-writing", "writing-for-agents"],
] as const;

test("every listed skill has a positive trigger and each close pair has negatives in both directions", () =>
	run(
		Effect.gen(function* () {
			const skills = listedSkills();
			const triggers = yield* triggerCases;
			const names = Arr.map(skills, ({ name }) => name);

			const pairs = Arr.flatMap(Record.toEntries(triggers), ([name, { negative }]) =>
				Arr.map(negative, ({ owner }) => [name, owner]),
			);

			expect(Arr.sort(Record.keys(triggers), Str.Order)).toEqual(Arr.sort(names, Str.Order));

			for (const [left, right] of closePairs) {
				expect(pairs).toContainEqual([left, right]);
				expect(pairs).toContainEqual([right, left]);
			}

			expect(routingFailures({ corpus: corpusOf(skills), triggers })).toEqual([]);
		}),
	));

test("only the prototype skill and playbook share a model-visible name", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const skills = Arr.map(listedSkills(), ({ name }) => name);

			const folders = yield* Effect.forEach(["principles", "playbooks"], (kind) =>
				fs.readDirectory(`${import.meta.dirname}/../../../agent/${kind}`),
			);

			const files = Arr.filter(Arr.flatten(folders), Str.endsWith(".md"));
			const names = [...skills, ...Arr.map(files, Str.replace(/\.md$/u, ""))];

			expect(skills).toContain("prototype");
			expect(folders[1]).toContain("prototype.md");
			expect(Arr.filter(names, (name, index) => names.indexOf(name) !== index)).toEqual(["prototype"]);
		}),
	));

test("a skill whose description reads like another's, or that shares another's name, collides with it", () => {
	const flaky = "Find flaky tests. Use when a test fails only sometimes.";

	const skills = [
		{ name: "flaky-tests", description: flaky },
		{ name: "flaky-hunt", description: flaky },
		{ name: "release-notes", description: "Write release notes." },
		{ name: "release-notes", description: "Cut a version and tag it." },
	];

	const found = Arr.map(collisions(skills), Str.replace(/ are \S+ alike$/u, " are alike"));

	expect(found).toEqual(["two entries are named release-notes", "flaky-tests and flaky-hunt are alike"]);
});

test("no two skill descriptions the model sees read alike", () => {
	expect(collisions(listedSkills())).toEqual([]);
});
