import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Str from "effect/String";

const escape = "\u001B";

const terminator = `${escape}\\`;

const within = (low: string, high: string) => (char: string | undefined) =>
	char !== undefined && char >= low && char <= high;

const isCsiInside = within(" ", "?");

const isCsiFinal = within("@", "~");

const isIntermediate = within(" ", "/");

const isEscapeFinal = within("0", "~");

const scanned = ({
	text,
	from,
	inside,
	final,
}: {
	readonly text: string;
	readonly from: number;
	readonly inside: (char: string | undefined) => boolean;
	readonly final: (char: string | undefined) => boolean;
}): Option.Option<number> => {
	let at = from;

	while (inside(text[at])) {
		at += 1;
	}

	if (at === text.length) {
		return Option.none();
	}

	return Option.some(final(text[at]) ? at + 1 : at);
};

const terminated = (text: string, from: number, ends: ReadonlyArray<string>): Option.Option<number> => {
	const after = Str.slice(from)(text);
	const endAt = (end: string) => Option.map(Str.indexOf(end)(after), (at) => from + at + end.length);
	const found = Arr.getSomes(Arr.map(ends, endAt));

	return Arr.isReadonlyArrayNonEmpty(found) ? Option.some(Arr.min(found, Num.Order)) : Option.none();
};

const endOf = (text: string, start: number): Option.Option<number> => {
	const kind = text[start + 1];

	if (kind === undefined) {
		return Option.none();
	}

	if (kind === "[") {
		return scanned({ text, from: start + 2, inside: isCsiInside, final: isCsiFinal });
	}

	if (kind === "]") {
		return terminated(text, start + 2, ["\u0007", terminator]);
	}

	if (Str.includes(kind)("P^_X")) {
		return terminated(text, start + 2, [terminator]);
	}

	return scanned({ text, from: start + 1, inside: isIntermediate, final: isEscapeFinal });
};

const shownFor = (sequence: string) => {
	if (!Str.startsWith(`${escape}[`)(sequence)) {
		return "";
	}

	if (Str.endsWith("C")(sequence)) {
		return " ";
	}

	return Str.endsWith("H")(sequence) || Str.endsWith("f")(sequence) ? "\n" : "";
};

const shownOf = (char: string, next: string | undefined) => {
	if (char === "\r") {
		return next === "\n" ? "" : "\n";
	}

	return char === "\n" || char === "\t" || (char >= " " && char !== "\u007F") ? char : "";
};

export const plainOf = ({ carried, chunk }: { readonly carried: string; readonly chunk: string }) => {
	const text = carried + chunk;
	let plain = "";
	let at = 0;

	while (at < text.length) {
		const char = text[at] ?? "";
		const next = text[at + 1];

		if (char === escape) {
			const end = endOf(text, at);

			if (Option.isNone(end)) {
				return { plain, rest: Str.slice(at)(text) };
			}

			plain += shownFor(Str.slice(at, end.value)(text));
			at = end.value;
		} else if (char === "\r" && next === undefined) {
			return { plain, rest: char };
		} else {
			plain += shownOf(char, next);
			at += 1;
		}
	}

	return { plain, rest: "" };
};
