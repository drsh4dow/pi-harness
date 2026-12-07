import type { Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agentFileText } from "#src/client/pi/index.ts";
import { Role, Roles } from "#src/features/owned-work/index.ts";
import { parseFrontmatter } from "#src/primitives/frontmatter.ts";
import type { Problem } from "./kinds.ts";

const Audience = Schema.Struct({ for: Schema.optionalKey(Roles) });

const decodeAudience = Schema.decodeUnknownEffect(Audience);

export const rolesOf = Effect.fn("rolesOf")(function* (filePath: string) {
	const text = yield* agentFileText(filePath);
	const { frontmatter } = yield* Effect.try({ try: () => parseFrontmatter(text), catch: String });
	const fields = yield* decodeAudience(frontmatter);
	const roles: ReadonlyArray<Role> = fields.for ?? Role.literals;

	return roles;
});

export const skillsFor = <Found extends Pick<Skill, "filePath">>({
	role,
	skills,
}: {
	role: Role;
	skills: ReadonlyArray<Found>;
}) =>
	Effect.gen(function* () {
		const [fitting, problems] = yield* Effect.partition(skills, (skill) =>
			rolesOf(skill.filePath).pipe(
				Effect.mapBoth({
					onSuccess: (roles) => (roles.includes(role) ? [skill] : []),
					onFailure: (error): Problem => ({ file: skill.filePath, why: String(error) }),
				}),
			),
		);

		return { skills: Arr.flatten(fitting), problems };
	});

const rule = `Skills are workflows, not suggestions. A loaded skill is binding when its trigger matches and no exclusion does. Run every step in order, each to its completion criterion, and apply every reference rule. A small task, hurry, or a familiar skill is no reason to skip a step, since the description is not the workflow. A step already done counts once you record its result.

A skill's file is \`<dir>/<name>/SKILL.md\`, with the \`dir\` its list names, or the path in parentheses after its name. Relative paths in a skill resolve against its directory.

A user message naming \`/skill:<name>\` or \`/skills:<name>\` asks for that skill, listed or not. Find \`<name>/SKILL.md\` in each listed \`dir\`, then anywhere on disk, and run it as if listed.`;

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
