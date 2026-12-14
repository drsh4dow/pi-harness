import type { Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";

const rule = `Use a listed skill when it fits the task, or when the user asks for it. A skill's file is \`<dir>/<name>/SKILL.md\`, with the \`dir\` its list names, or the path in parentheses after its name. Relative paths in a skill resolve against its directory.

A user message naming \`/skill:<name>\` or \`/skills:<name>\` explicitly requests that skill, listed or not. Read \`<name>/SKILL.md\` from a listed \`dir\` or on disk and follow it.`;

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
