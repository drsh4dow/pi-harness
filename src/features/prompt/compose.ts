import type { NormalizedBuildSystemPromptOptions, Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type SkillRef, agentFileText } from "#src/client/pi/index.ts";
import { indexes } from "./indexes.ts";
import { skillsSection } from "./skills.ts";
import { xmlText } from "./xml.ts";

const declaredTools = (options: NormalizedBuildSystemPromptOptions) =>
	Arr.difference(options.selectedTools, options.hiddenTools);

const rulesSection = (options: NormalizedBuildSystemPromptOptions) => {
	const declared = declaredTools(options);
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

export const version = "<!-- pi-routing:v3 -->";

export const rootIdentity = "You are a coding agent operating inside a custom harness.";

export const workerIdentity = "You are a worker. Your final reply goes to your parent.";

type Identity =
	| { readonly role: "root"; readonly level: 1; readonly readOnly: false }
	| { readonly role: "worker"; readonly level: 2 | 3; readonly readOnly: boolean };

export const primary = { role: "root", level: 1, readOnly: false } as const satisfies Identity;

const workerRole = (readOnly: boolean) =>
	`<role>\n${workerIdentity}${readOnly ? "\nThis assignment is read-only. Edit nothing." : ""}\n</role>`;

class InstructionsUnavailable extends Schema.TaggedError<InstructionsUnavailable, { readonly brand: unique symbol }>()(
	"InstructionsUnavailable",
	{ message: Schema.String },
) {}

const required = Effect.fn("required")(function* (file: string) {
	const refused = (why: string) =>
		InstructionsUnavailable.make({ message: `Cannot load required instructions ${file}: ${why}` });

	const text = yield* agentFileText(file).pipe(
		Effect.mapBoth({ onFailure: ({ reason }) => refused(reason._tag), onSuccess: Str.trim }),
	);

	return Str.isNonEmpty(text) ? text : yield* refused("blank file");
});

export const preambleOf = Effect.fn("preambleOf")(function* (agentDir: string, identity: Identity) {
	const shared = yield* required(`${agentDir}/SYSTEM.md`);
	const role = yield* required(`${agentDir}/${identity.role === "root" ? "primary" : "worker"}.md`);
	const guides = yield* indexes(agentDir);

	const system = Str.startsWith(rootIdentity)(shared)
		? shared
		: `${rootIdentity}\n\n<instructions>\n${xmlText(shared)}\n</instructions>`;

	const restriction = identity.role === "worker" ? workerRole(identity.readOnly) : "";

	return Arr.join(Arr.filter([system, restriction, role, guides, version], Str.isNonEmpty), "\n\n");
});

export type RoutingSnapshot = Identity & {
	readonly cwd: string;
	readonly preamble: string;
	readonly skillsSection: Option.Option<string>;
	readonly codemodeSkillsSection: Option.Option<string>;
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

const visibleSkillRefs = (skills: ReadonlyArray<Skill>): ReadonlyArray<typeof SkillRef.Type> =>
	Arr.flatMap(skills, ({ name, filePath, disableModelInvocation }) =>
		disableModelInvocation ? [] : [{ kind: "skill", name, path: filePath }],
	);

export const prepare = (options: Options) => {
	options.customPrompt = `${rootIdentity}\n\n${workerRole(true)}`;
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
	agentDir,
	identity,
	preamble,
	options,
}: {
	readonly agentDir: string;
	readonly identity: Identity;
	readonly preamble: string;
	readonly options: Selection;
}): RoutingSnapshot => {
	const skills = capturedSkills(options);
	const shared = Arr.filter(skills, ({ filePath }) => filePath !== `${agentDir}/skills/classify/SKILL.md`);

	return {
		...identity,
		cwd: options.cwd,
		preamble,
		skillsSection: skillsSection(shared),
		codemodeSkillsSection: skillsSection(skills),
		skillRefs: visibleSkillRefs(shared),
	};
};

export const routingSnapshot = Effect.fn("routingSnapshot")(function* (
	agentDir: string,
	identity: Identity,
	options: Selection,
) {
	const path = yield* Path.Path;
	const preamble = yield* preambleOf(agentDir, identity);

	return compose({ agentDir: path.resolve(agentDir), identity, preamble, options });
});

export const project = (snapshot: RoutingSnapshot) => (options: Options) => {
	options[snapshotKey] = snapshot;
	options.customPrompt = snapshot.preamble;

	const readable = Arr.some(options.selectedTools, (name) => name === "read" || name === "bash");

	const section = Arr.contains(declaredTools(options), "codemode")
		? snapshot.codemodeSkillsSection
		: snapshot.skillsSection;

	if (readable && Option.isSome(section)) {
		options.sections["skills"] = section.value;
	}
};
