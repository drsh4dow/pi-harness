import type { Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";

import { attribute, cue, xmlText } from "./xml.ts";

const rule = `Follow the non-negotiables and requested skills, including unlisted ones. Treat /skill:name or /skills:name anywhere in the request as a direct request. Otherwise read only matching skills. A mention is not a requirement. Combine guides for distinct needs.
Use the index instead of searching directories. Open dir/name/SKILL.md or the path shown. Use trusted locations only. Resolve relative paths from the skill's directory. Skip a second read if the full body is already present.`;

type Listed = Pick<Skill, "name" | "description" | "filePath" | "disableModelInvocation">;

const located = ({ name, description, filePath }: Listed) => {
	const tail = `/${name}/SKILL.md`;

	return Str.endsWith(tail)(filePath)
		? Result.succeed({ dir: Str.slice(0, -tail.length)(filePath), line: `${cue(name)}: ${cue(description)}` })
		: Result.fail(`${cue(name)} (${xmlText(filePath)}): ${cue(description)}`);
};

const list = (location: string, lines: ReadonlyArray<string>) =>
	`<available_skills${location}>\n${Arr.join(lines, "\n")}\n</available_skills>`;

export const skillsSection = (skills: ReadonlyArray<Listed>) => {
	const shown = Arr.filter(skills, (skill) => !skill.disableModelInvocation);
	const [placed, unplaced] = Arr.partition(shown, located);

	const folders = Record.map(
		Arr.groupBy(placed, ({ dir }) => dir),
		Arr.map(({ line }) => line),
	);

	const lists = [
		...Arr.map(Record.toEntries(folders), ([dir, lines]) => list(` dir="${attribute(dir)}"`, lines)),
		...(Arr.isReadonlyArrayNonEmpty(unplaced) ? [list("", unplaced)] : []),
	];

	return Arr.isReadonlyArrayNonEmpty(lists) ? Option.some(`${rule}\n\n${Arr.join(lists, "\n")}`) : Option.none();
};
