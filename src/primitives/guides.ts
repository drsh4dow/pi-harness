import * as Arr from "effect/Array";
import * as Str from "effect/String";

const entryName = /^(?:- )?(?<name>[a-z0-9-]+)(?: \([^\n]*\))?:/gmu;
const xmlName = /<name>(?<name>[a-z0-9-]+)<\/name>/gu;
const principle = /^(?:- )?\*\*(?<title>[^*\n]+\.|Sequence Work into Verifiable Units)\*\*/gimu;

const blocksOf = (tag: string, text: string) =>
	Arr.map([...Str.matchAll(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`, "gu"))(text)], ([block]) => block);

const namesIn = (text: string) =>
	Arr.flatMap([...Str.matchAll(entryName)(text), ...Str.matchAll(xmlName)(text)], (match) => {
		const name = match.groups?.["name"];

		return name === undefined ? [] : [name];
	});

const slugOf = (title: string) => {
	const words = Str.replaceAll(/[^a-z0-9 -]/gu, "")(Str.toLowerCase(title));
	const slug = Str.replaceAll(/ +/gu, "-")(words);

	return slug === "sequence-work-into-verifiable-units" ? "sequence-verifiable-units" : slug;
};

export const preambleKeys = (text: string) => {
	const sections = Str.split(text, /^(?=#{1,3} |<)/mu);

	const principles = [
		...blocksOf("principles", text),
		...Arr.filter(sections, (block) => /^## Principles\s*$/mu.test(block)),
	];

	const playbooks = [
		...blocksOf("playbooks", text),
		...Arr.filter(sections, (block) => /^## Playbooks\s*$/mu.test(block)),
	];

	return [
		...Arr.map(Arr.flatMap(principles, namesIn), (name) => `principle:${name}`),
		...Arr.flatMap(principles, (block) =>
			Arr.map([...Str.matchAll(principle)(block)], (match) => `principle:${slugOf(match.groups?.["title"] ?? "")}`),
		),
		...Arr.map(Arr.flatMap(playbooks, namesIn), (name) => `playbook:${name}`),
	];
};

export const listedIn = (text: string): ReadonlySet<string> => {
	const skills = Arr.flatMap(blocksOf("available_skills", text), namesIn);

	return new Set([...Arr.map(skills, (name) => `skill:${name}`), ...preambleKeys(text)]);
};
