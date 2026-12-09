import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { escaped, linesOf, shellWord, twoDigits, unescaped } from "./text.ts";

test("linesOf splits text on newlines and drops the empty lines", () => {
	expect(linesOf("")).toEqual([]);
	expect(linesOf("\n\n")).toEqual([]);
	expect(linesOf("one")).toEqual(["one"]);
	expect(linesOf("one\n")).toEqual(["one"]);
	expect(linesOf("one\n\ntwo\n")).toEqual(["one", "two"]);
	expect(linesOf(" \n\tx")).toEqual([" ", "\tx"]);
});

test("twoDigits pads a number below 10 with one zero", () => {
	expect(Arr.map([0, 9, 10, 59, 123], twoDigits)).toEqual(["00", "09", "10", "59", "123"]);
});

test("shellWord leaves a plain word bare and quotes the rest", () => {
	expect(shellWord("release/v1.2@host:8080,a=b%c+d-e_f")).toBe("release/v1.2@host:8080,a=b%c+d-e_f");
	expect(shellWord("two words")).toBe("'two words'");
	expect(shellWord("it's")).toBe(String.raw`'it'\''s'`);
	expect(shellWord("")).toBe("''");
});

const words = ["plain", "", "two words", "it's", "''", "$HOME", "`date`", "a\nb", "*", "~", "\\", "é😀", "-n"];

const printWords = `printf '%s\\0' ${Arr.join(Arr.map(words, shellWord), " ")}`;

test("sh reads each shellWord back as the word it quoted", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const run = Bun.spawn(["sh", "-c", printWords], { stdout: "pipe" });
			const printed = yield* Effect.promise(() => new Response(run.stdout).text());

			expect(Arr.dropRight(Str.split(printed, "\0"), 1)).toEqual(words);
		}),
	));

test("escaped makes every RegExp metacharacter, * included, match itself", () => {
	const literal = String.raw`a.b*c+d?e^f$g{h}i(j)k|l[m]n\o`;
	const pattern = new RegExp(`^${escaped(literal)}$`, "u");

	expect(escaped("a.b*c")).toBe(String.raw`a\.b\*c`);
	expect(pattern.test(literal)).toBe(true);
	expect(pattern.test(Str.replace("*", "x")(literal))).toBe(false);
	expect(escaped("plain-word/ok")).toBe("plain-word/ok");
});

test("unescaped turns the newline, tab and quote escapes into their characters and leaves the others", () => {
	expect(unescaped(String.raw`a\nb`)).toBe("a\nb");
	expect(unescaped(String.raw`a\tb`)).toBe("a\tb");
	expect(unescaped(String.raw`say \"hi\"`)).toBe('say "hi"');
	expect(unescaped(String.raw`a\rb\u0041`)).toBe(String.raw`a\rb\u0041`);
	expect(unescaped("")).toBe("");
});
