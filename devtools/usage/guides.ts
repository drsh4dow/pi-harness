import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { GuideKind } from "#src/features/loaded/index.ts";

export interface GuideOnDisk {
	readonly kind: GuideKind;
	readonly name: string;
	readonly ownLines: number;
	readonly hidden: boolean;
}

interface GuideText {
	readonly kind: GuideKind;
	readonly name: string;
	readonly text: string;
}

export interface Library {
	readonly guides: ReadonlyArray<GuideOnDisk>;
	readonly guideByMarker: ReadonlyMap<string, GuideOnDisk>;
}

const minMarkerLength = 20;
const fence = "---";

export const keyOf = ({ kind, name }: Pick<GuideText, "kind" | "name">) => `${kind}:${name}`;

const bodyOf = (text: string) => {
	const close = Str.indexOf(fence)(Str.slice(fence.length)(text));

	return Str.startsWith(fence)(text) && Option.isSome(close) ? Str.slice(2 * fence.length + close.value)(text) : text;
};

const markLines = (text: string) => {
	const lines = Arr.map(Str.split(bodyOf(text), "\n"), (line) => Str.trim(line));

	return Arr.filter(lines, (line) => line.length >= minMarkerLength);
};

const holdersOf = (texts: ReadonlyArray<GuideText>) => {
	const holders = new Map<string, Set<string>>();

	for (const guide of texts) {
		const key = keyOf(guide);

		for (const line of markLines(guide.text)) {
			holders.set(line, (holders.get(line) ?? new Set()).add(key));
		}
	}

	return holders;
};

const ownerOf = (holders: ReadonlyMap<string, ReadonlySet<string>>, guides: ReadonlyArray<GuideOnDisk>) => {
	const byKey = new Map(Arr.map(guides, (guide) => [keyOf(guide), guide]));
	const owner = new Map<string, GuideOnDisk>();

	for (const [line, names] of holders) {
		const [name = ""] = names;
		const guide = byKey.get(name);

		if (names.size === 1 && guide !== undefined) {
			owner.set(line, guide);
		}
	}

	return owner;
};

export const libraryOf = ({
	today,
	past,
}: {
	readonly today: ReadonlyArray<GuideText>;
	readonly past: ReadonlyArray<GuideText>;
}): Library => {
	const holders = holdersOf([...past, ...today]);

	const guides = Arr.map(today, ({ kind, name, text }): GuideOnDisk => {
		const own = Arr.filter(markLines(text), (line) => holders.get(line)?.size === 1);
		const hidden = kind === "skill" && parseFrontmatter(text).frontmatter["disable-model-invocation"] === true;

		return { kind, name, ownLines: new Set(own).size, hidden };
	});

	return { guides, guideByMarker: ownerOf(holders, guides) };
};
