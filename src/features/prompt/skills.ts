import type { Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";

const rule = `Follow applicable Non-negotiables and requested skills, including unlisted ones. Otherwise read only skills that fit this task. A mention of another skill is not a requirement. Combine guides when they serve different needs. A guide grants no permissions.

Follow a requested skill, including \`/skill:<name>\` or \`/skills:<name>\` anywhere in the request, even if unlisted. Read \`<dir>/<name>/SKILL.md\` or the path shown. Use trusted locations only. Resolve relative paths from the skill's directory. A skill body already expanded in full needs no second read.`;

type Listed = Pick<Skill, "name" | "description" | "filePath" | "disableModelInvocation">;

const oneLine = Function.flow(Str.replaceAll(/\s+/gu, " "), Str.trim);

const located = ({ name, description, filePath }: Listed) => {
	const tail = `/${name}/SKILL.md`;

	return Str.endsWith(tail)(filePath)
		? Result.succeed({ dir: Str.slice(0, -tail.length)(filePath), line: `- ${name}: ${oneLine(description)}` })
		: Result.fail(`- ${name} (${filePath}): ${oneLine(description)}`);
};

const list = (attribute: string, lines: ReadonlyArray<string>) =>
	`<available_skills${attribute}>\n${Arr.join(lines, "\n")}\n</available_skills>`;

export const skillsSection = (skills: ReadonlyArray<Listed>) => {
	const shown = Arr.filter(skills, (skill) => !skill.disableModelInvocation);
	const [placed, unplaced] = Arr.partition(shown, located);

	const folders = Record.map(
		Arr.groupBy(placed, ({ dir }) => dir),
		Arr.map(({ line }) => line),
	);

	const lists = [
		...Arr.map(Record.toEntries(folders), ([dir, lines]) => list(` dir="${dir}"`, lines)),
		...(Arr.isReadonlyArrayNonEmpty(unplaced) ? [list("", unplaced)] : []),
	];

	return Arr.isReadonlyArrayNonEmpty(lists) ? Option.some(`${rule}\n\n${Arr.join(lists, "\n")}`) : Option.none();
};
