import * as Arr from "effect/Array";
import * as Str from "effect/String";

const entryName = /^- (?<name>[a-z0-9-]+)(?: \([^)]*\))?: /gmu;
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

export const listedIn = (prompt: string): ReadonlySet<string> => {
	const skills = blocksOf("available_skills", prompt);
	const sections = Str.split(prompt, /^(?=#{1,2} |<)/mu);
	const principles = [...blocksOf("principles", prompt), ...Arr.filter(sections, Str.startsWith("## Principles\n"))];
	const playbooks = [...blocksOf("playbooks", prompt), ...Arr.filter(sections, Str.startsWith("## Playbooks\n"))];

	return new Set([
		...Arr.map(Arr.flatMap(skills, namesIn), (name) => `skill:${name}`),
		...Arr.map(Arr.flatMap(playbooks, namesIn), (name) => `playbook:${name}`),
		...Arr.map(Arr.flatMap(principles, namesIn), (name) => `principle:${name}`),
		...Arr.flatMap(principles, (text) =>
			Arr.map([...Str.matchAll(principle)(text)], (match) => `principle:${slugOf(match.groups?.["title"] ?? "")}`),
		),
	]);
};
