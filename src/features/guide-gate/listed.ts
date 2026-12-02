import * as Arr from "effect/Array";
import * as Str from "effect/String";

const entryName = /^- (?<name>[a-z0-9-]+)(?: \([^)]*\))?: /gmu;
const xmlName = /<name>(?<name>[a-z0-9-]+)<\/name>/gu;

const blocksOf = (tag: string, text: string) =>
	Arr.map([...Str.matchAll(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`, "gu"))(text)], ([block]) => block);

const namesIn = (text: string) =>
	Arr.flatMap([...Str.matchAll(entryName)(text), ...Str.matchAll(xmlName)(text)], (match) => {
		const name = match.groups?.["name"];

		return name === undefined ? [] : [name];
	});

export const listedIn = (prompt: string): ReadonlySet<string> =>
	new Set(
		Arr.flatMap(
			[...blocksOf("principles", prompt), ...blocksOf("playbooks", prompt), ...blocksOf("available_skills", prompt)],
			namesIn,
		),
	);
