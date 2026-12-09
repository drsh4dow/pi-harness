import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { linesOf } from "#src/primitives/text.ts";

const repo = `${import.meta.dirname}/../..`;
const exempt = new Set(["agent/skills/unslop/SKILL.md"]);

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

const violationsIn = (file: string, text: string): ReadonlyArray<string> =>
	Arr.flatMap(proseLines(text), ({ number, prose }) =>
		Arr.flatMap(rules, ({ name, pattern }) =>
			Arr.map(Arr.fromIterable(Str.matchAll(pattern)(prose)), ([match]) => `${file}:${number}: ${name}: ${match}`),
		),
	);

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
			!exempt.has(file) &&
			!Str.endsWith("/UPSTREAM.md")(file) &&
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

			expect(files.length).toBeGreaterThan(100);
			expect(Arr.flatten(violations)).toEqual([]);
		}),
	));
