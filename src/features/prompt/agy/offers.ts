import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Str from "effect/String";

import { linesOf } from "#src/primitives/text.ts";

const principleName = (line: string) => {
	const title = /^(?:- )?\*\*(?<title>[^*]+\.|Sequence Work into Verifiable Units)\*\*/u.exec(line)?.groups?.["title"];

	if (title === "Sequence Work into Verifiable Units") {
		return "sequence-verifiable-units";
	}

	return title === undefined
		? undefined
		: Function.pipe(title, Str.toLowerCase, Str.replaceAll(/[^a-z0-9 -]/gu, ""), Str.replaceAll(/ +/gu, "-"));
};

interface Offered {
	readonly preamble: string;
	readonly section?: string | undefined;
	readonly skillRefs: ReadonlyArray<{ readonly name: string }>;
}

export const guideKeys = ({ preamble, section, skillRefs }: Offered) => {
	const keys = Arr.map(section === undefined ? [] : skillRefs, ({ name }) => `skill:${name}`);
	let heading = "";

	for (const line of linesOf(preamble)) {
		if (Str.startsWith("## ")(line)) {
			heading = Str.trim(line);
		} else if (heading === "## Principles") {
			const name = principleName(line);

			if (name !== undefined) {
				keys.push(`principle:${name}`);
			}
		} else if (heading === "## Playbooks") {
			const name = /^- (?<slug>[a-z0-9-]+):/u.exec(line)?.groups?.["slug"];

			if (name !== undefined) {
				keys.push(`playbook:${name}`);
			}
		}
	}

	return Arr.dedupe(keys);
};
