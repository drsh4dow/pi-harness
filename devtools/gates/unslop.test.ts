import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { linesOf } from "#src/primitives/text.ts";

const repo = `${import.meta.dirname}/../..`;

interface Rule {
	readonly name: string;
	readonly pattern: RegExp;
}

const rules: ReadonlyArray<Rule> = [
	{ name: "em dash", pattern: /—/gu },
	{ name: "en dash", pattern: /–/gu },
	{ name: "arrow", pattern: /[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F]/gu },
	{ name: "curly quote", pattern: /[“”‘’]/gu },
	{ name: "emoji", pattern: /(?![\u2190-\u21FF])\p{Extended_Pictographic}/gu },
	{
		name: "AI word",
		pattern:
			/\b(?:additionally|crucial|delve|enhance|foster|landscape|pivotal|showcase|testament|underscore|vibrant)\b/giu,
	},
];

interface Line {
	readonly number: number;
	readonly prose: string;
}

const fenceMarker = /^\s*(?<marker>`{3,}|~{3,})/u;
const codeSpan = /(?<ticks>`+).*?\k<ticks>/gu;

const closes = (open: string, marker: string) =>
	Str.startsWith(Str.slice(0, 1)(open))(marker) && marker.length >= open.length;

const step = (fence: Option.Option<string>, line: string, index: number) => {
	const marker = Option.fromNullishOr(fenceMarker.exec(line)?.groups?.["marker"]);

	if (Option.isSome(fence)) {
		const closed = Option.isSome(marker) && closes(fence.value, marker.value);

		return [closed ? Option.none<string>() : fence, Arr.empty<Line>()] as const;
	}

	return Option.isSome(marker)
		? ([marker, Arr.empty<Line>()] as const)
		: ([fence, Arr.of({ number: index + 1, prose: Str.replaceAll(codeSpan, "")(line) })] as const);
};

const proseLines = (text: string): ReadonlyArray<Line> =>
	Arr.flatten(Arr.mapAccum(Str.split(text, "\n"), Option.none<string>(), step)[1]);

const unslop = "agent/skills/unslop/SKILL.md";

const blood = "agent/skills/blood";

const verbatimBlood = new Map([
	[`${blood}/SKILL.md`, "ddbda4d03ec3678538d1698ce33eb683c02e9f7d97b187f2a148111596cf4a5a"],
	[`${blood}/references/language.md`, "c33b6341553ab472d7221c68d1fee151a12af49f7a0fe944977d1f249ab00c46"],
	[`${blood}/references/traps.md`, "758bc06853b57ef5a539444d5a1b3bb9e9327e4549d076670c6a6accb6e486e0"],
]);

const violationsIn = (file: string, text: string): ReadonlyArray<string> => {
	const digest = verbatimBlood.get(file);

	if (digest !== undefined && Bun.SHA256.hash(text, "hex") === digest) {
		return [];
	}

	return Arr.flatMap(proseLines(text), ({ number, prose }) => {
		if (file === unslop && Str.startsWith("7. No AI vocabulary: ")(prose)) {
			return [];
		}

		return Arr.flatMap(rules, ({ name, pattern }) =>
			Arr.map(Arr.fromIterable(Str.matchAll(pattern)(prose)), ([match]) => `${file}:${number}: ${name}: ${match}`),
		);
	});
};

const corpus = "agent/skills/statechart/scripts/test/lean-corpus";

const verbatim = new Set([
	"agent/references/bugbot-triage.md",
	`${corpus}/Clean/report.md`,
	`${corpus}/ErrorTactic/report.md`,
	`${corpus}/Mutual/report.md`,
	`${corpus}/WithSorry/report.md`,
]);

const ignoredPaths = Effect.promise(() =>
	Bun.$`git -C ${repo} ls-files --others --ignored --exclude-standard --directory agent`.text(),
).pipe(Effect.map(linesOf));

const linted = Effect.gen(function* () {
	const ignored = yield* ignoredPaths;

	const files = yield* Effect.promise(() =>
		Array.fromAsync(new Bun.Glob("agent/**/*.md").scan({ cwd: repo, onlyFiles: true })),
	);

	const kept = Arr.filter(
		files,
		(file) =>
			!verbatim.has(file) &&
			!/^agent\/.*\/UPSTREAM\.md$/u.test(file) &&
			!Arr.some(ignored, (path) => Str.startsWith(path)(file)),
	);

	return Arr.sort(kept, Order.String);
});

test("the unslop lint flags each tell in prose and skips fenced and inline code", () => {
	const text = Arr.join(
		[
			"Ship it — then “rest” → home 🚀 and Delve into a landscape.",
			"An underscored word and `a — b` stay.",
			"```",
			"a — b → c",
			"```",
			"~~~~",
			"```",
			"crucial",
			"~~~~",
			"Additionally, done.",
		],
		"\n",
	);

	expect(violationsIn("x.md", text)).toEqual([
		"x.md:1: em dash: —",
		"x.md:1: arrow: →",
		"x.md:1: curly quote: “",
		"x.md:1: curly quote: ”",
		"x.md:1: emoji: 🚀",
		"x.md:1: AI word: Delve",
		"x.md:1: AI word: landscape",
		"x.md:10: AI word: Additionally",
	]);
});

test("edits to a verbatim Blood file still go through prose lint", () => {
	for (const file of verbatimBlood.keys()) {
		expect(violationsIn(file, "Ship it — now.")).toEqual([`${file}:1: em dash: —`]);
	}
});

test("only unslop's vocabulary list can name the banned words", () => {
	const list = "7. No AI vocabulary: enhance.";

	expect(violationsIn(unslop, `${list}\nEnhance the prose.`)).toEqual([`${unslop}:2: AI word: Enhance`]);
	expect(violationsIn("other.md", list)).toEqual(["other.md:1: AI word: enhance"]);
});

test("agent markdown has no unslop tells outside code", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const files = yield* linted;

			const violations = yield* Effect.forEach(
				files,
				(file) =>
					Effect.promise(() => Bun.file(`${repo}/${file}`).text()).pipe(
						Effect.map((text) => violationsIn(file, text)),
					),
				{ concurrency: 16 },
			);

			expect(files).toContain("agent/skills/grilling/SKILL.md");
			expect(files).toContain("agent/instructions/code-reviewer.md");
			expect(files).toContain(unslop);
			expect(files).toContain(`${corpus}/BranchFold/report.md`);
			expect(Arr.flatten(violations)).toEqual([]);
		}),
	));
