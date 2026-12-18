import * as Arr from "effect/Array";

import { preambleKeys } from "#src/primitives/guides.ts";

interface Offered {
	readonly preamble: string;
	readonly section?: string | undefined;
	readonly skillRefs: ReadonlyArray<{ readonly name: string }>;
}

export const guideKeys = ({ preamble, section, skillRefs }: Offered) => {
	const skills = Arr.map(section === undefined ? [] : skillRefs, ({ name }) => `skill:${name}`);

	return Arr.dedupe([...skills, ...preambleKeys(preamble)]);
};
