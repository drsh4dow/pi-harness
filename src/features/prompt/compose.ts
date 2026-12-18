import type { NormalizedBuildSystemPromptOptions, Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { skillsSection } from "./skills.ts";

export const bullets = (lines: ReadonlyArray<string>) =>
	Arr.join(
		Arr.map(lines, (line) => `- ${line}`),
		"\n",
	);

const rulesSection = (options: NormalizedBuildSystemPromptOptions) => {
	const declared = Arr.difference(options.selectedTools, options.hiddenTools);
	const has = (name: string) => Arr.contains(declared, name);
	const shell = has("bash") && !Arr.some(["grep", "find", "ls"], has);
	const core = Arr.filter(["read", "bash", "edit", "write"], has);

	return bullets([
		...(shell ? ["Use bash for file operations like ls, rg, find"] : []),
		...Arr.flatMap(core, (name) => options.toolGuidelines[name] ?? []),
		"Be concise in your responses",
		"Show file paths clearly when working with files",
		...(has("codemode") ? ["Prefer codemode over multiple tool calls"] : []),
	]);
};

export const version = "<!-- pi-routing:v1 -->";

const workerIdentity = "You are a worker. Your final reply goes to your parent.";

export const primaryPreamble = (system: string) =>
	`${Str.trim(system) || "You are a coding agent operating inside a custom harness."}\n\n${version}`;

const headings = ["### Shared triggers", "## Principles", "## Playbooks"];

const section = (system: string, heading: string) => {
	const blocks = Str.split(system, /^(?=#{1,3} )/mu);

	return Arr.findFirst(blocks, (block) => Str.startsWith(`${heading}\n`)(block)).pipe(Option.map(Str.trim));
};

export const sharedSlice = (system: string) =>
	Option.map(Option.all(Arr.map(headings, (heading) => section(system, heading))), Arr.join("\n\n"));

export const workerPrompt = ({
	shared,
	brief: { readOnly },
}: {
	readonly shared: string;
	readonly brief: { readonly readOnly: boolean };
}) =>
	Arr.join(
		Arr.filter([workerIdentity, readOnly ? "This assignment is read-only." : "", shared, version], Str.isNonEmpty),
		"\n\n",
	);

type Identity =
	| { readonly role: "root"; readonly level: 1; readonly readOnly: false }
	| { readonly role: "worker"; readonly level: 2 | 3; readonly readOnly: boolean };

export type RoutingSnapshot = Identity & {
	readonly cwd: string;
	readonly preamble: string;
	readonly skillsSection: Option.Option<string>;
	readonly skillRefs: ReadonlyArray<{ readonly kind: "skill"; readonly name: string; readonly path: string }>;
};

const capture = Symbol.for("pi.routing.skills");

type Options = NormalizedBuildSystemPromptOptions & { [capture]?: ReadonlyArray<Skill> };

export const capturedSkills = (options: Options): ReadonlyArray<Skill> => {
	const readable = Arr.some(options.selectedTools, (name) => name === "read" || name === "bash");

	return readable ? (options[capture] ?? options.skills) : [];
};

export const prepare = (options: Options) => {
	options.customPrompt = workerIdentity;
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
	options,
}: {
	readonly identity: Identity;
	readonly system: string;
	readonly options: Options;
}): RoutingSnapshot => {
	const listed = Arr.filter(capturedSkills(options), (skill) => !skill.disableModelInvocation);

	return {
		...identity,
		cwd: options.cwd,
		preamble: identity.role === "root" ? primaryPreamble(system) : workerPrompt({ shared: system, brief: identity }),
		skillsSection: skillsSection(listed),
		skillRefs: Arr.map(listed, ({ name, filePath }) => ({ kind: "skill" as const, name, path: filePath })),
	};
};

export const project = (snapshot: RoutingSnapshot) => (options: Options) => {
	options.customPrompt = snapshot.preamble;

	if (Option.isSome(snapshot.skillsSection)) {
		options.sections["skills"] = snapshot.skillsSection.value;
	}
};
