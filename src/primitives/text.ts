import * as Arr from "effect/Array";
import * as Str from "effect/String";

export const linesOf = (text: string) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty);

export const twoDigits = (value: number) => Str.padStart(2, "0")(String(value));

export const shellWord = (word: string) =>
	/^[\w@%+=:,./-]+$/u.test(word) ? word : `'${Str.replaceAll("'", String.raw`'\''`)(word)}'`;

export const escaped = Str.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

export const unescaped = (text: string) =>
	Str.replaceAll(
		String.raw`\"`,
		'"',
	)(Str.replaceAll(String.raw`\t`, "\t")(Str.replaceAll(String.raw`\n`, "\n")(text)));
