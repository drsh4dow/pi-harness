import type { NormalizedBuildSystemPromptOptions, Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { SkillRef } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";
import { xmlText } from "./xml.ts";

const rulesSection = (options: NormalizedBuildSystemPromptOptions) => {
	const declared = Arr.difference(options.selectedTools, options.hiddenTools);
	const has = (name: string) => Arr.contains(declared, name);
	const shell = has("bash") && !Arr.some(["grep", "find", "ls"], has);
	const core = Arr.filter(["read", "bash", "edit", "write"], has);

	return Arr.join(
		Arr.map(
			[
				...(shell ? ["Use bash for file operations like ls, rg, find"] : []),
				...Arr.flatMap(core, (name) => options.toolGuidelines[name] ?? []),
				"Be concise in your responses",
				"Show file paths clearly when working with files",
				...(has("codemode") ? ["Prefer codemode over multiple tool calls"] : []),
			],
			xmlText,
		),
		"\n",
	);
};

export const version = "<!-- pi-routing:v2 -->";

export const rootIdentity = "You are a coding agent operating inside a custom harness.";

export const workerIdentity = "You are a worker. Your final reply goes to your parent.";

const primaryText = (system: string) => {
	const text = Str.trim(system);

	if (Str.startsWith(rootIdentity)(text)) {
		return text;
	}

	return text === "" ? rootIdentity : `${rootIdentity}\n\n<instructions>\n${xmlText(text)}\n</instructions>`;
};

export const sharedSlice = (system: string) =>
	Option.fromUndefinedOr(/^<non_negotiables>\n[\s\S]*?^<\/non_negotiables>$/mu.exec(system)?.[0]);

const workerRole = (readOnly: boolean) =>
	`${rootIdentity}\n\n<role>\n${workerIdentity}${readOnly ? "\nThis assignment is read-only. Edit nothing." : ""}\n</role>`;

export const preambleOf = ({
	system,
	guides,
	worker,
	readOnly = false,
}: {
	readonly system: string;
	readonly guides: string;
	readonly worker: boolean;
	readonly readOnly?: boolean;
}) => {
	const role = worker
		? [workerRole(readOnly), Option.getOrElse(sharedSlice(system), () => "")]
		: [primaryText(system)];

	return Arr.join(Arr.filter([...role, guides, version], Str.isNonEmpty), "\n\n");
};

type Identity =
	| { readonly role: "root"; readonly level: 1; readonly readOnly: false }
	| { readonly role: "worker"; readonly level: 2 | 3; readonly readOnly: boolean };

export type RoutingSnapshot = Identity & {
	readonly cwd: string;
	readonly preamble: string;
	readonly skillsSection: Option.Option<string>;
	readonly skillRefs: ReadonlyArray<typeof SkillRef.Type>;
};

const capture = Symbol.for("pi.routing.skills");
const snapshotKey = Symbol.for("pi.routing.snapshot");

interface Selection {
	readonly skills: ReadonlyArray<Skill>;
	readonly cwd: string;
	[capture]?: ReadonlyArray<Skill>;
	[snapshotKey]?: RoutingSnapshot;
}

type Options = NormalizedBuildSystemPromptOptions & Selection;

export const snapshotOf = (options: Selection) => options[snapshotKey];

export const capturedSkills = (options: Selection): ReadonlyArray<Skill> => options[capture] ?? options.skills;

export const visibleSkillRefs = (skills: ReadonlyArray<Skill>): ReadonlyArray<typeof SkillRef.Type> =>
	Arr.flatMap(skills, ({ name, filePath, disableModelInvocation }) =>
		disableModelInvocation ? [] : [{ kind: "skill", name, path: filePath }],
	);

export const prepare = (options: Options) => {
	options.customPrompt = workerRole(true);
	options.sections["cwd"] = xmlText(options.cwd);

	if (options.model !== undefined) {
		const { name, id, provider } = options.model;
		options.sections["model"] = xmlText(`${name} (id: ${id}, provider: ${provider})`);
	}

	options.contextFiles = [];
	options.appendSystemPrompt = "";
	options[capture] = capturedSkills(options);
	options.skills = [];
	options.sections["rules"] = rulesSection(options);
	delete options.sections["skills"];
};

export const compose = ({
	identity,
	system,
	guides,
	options,
}: {
	readonly identity: Identity;
	readonly system: string;
	readonly guides: string;
	readonly options: Options;
}): RoutingSnapshot => {
	const skills = capturedSkills(options);

	return {
		...identity,
		cwd: options.cwd,
		preamble: preambleOf({ system, guides, worker: identity.role === "worker", readOnly: identity.readOnly }),
		skillsSection: skillsSection(skills),
		skillRefs: visibleSkillRefs(skills),
	};
};

export const project = (snapshot: RoutingSnapshot) => (options: Options) => {
	options[snapshotKey] = snapshot;
	options.customPrompt = snapshot.preamble;

	const readable = Arr.some(options.selectedTools, (name) => name === "read" || name === "bash");

	if (readable && Option.isSome(snapshot.skillsSection)) {
		options.sections["skills"] = snapshot.skillsSection.value;
	}
};
