import type { Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import type { TObject } from "typebox";

import { PI_OWNED_WORK_AGY_AGENT, writeAgyOffers } from "#src/client/agy/index.ts";
import { owFlagOf } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF, agentFileText, readAgyContext, readBriefFile } from "#src/client/pi/index.ts";
import { type Role, canDelegate, delegateGuidelines, selfFromEnv, toolParams } from "#src/features/owned-work/index.ts";
import { bullets, primaryPreamble } from "#src/features/prompt/compose.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { workGuidelines } from "#src/features/state-folder/index.ts";
import { guideKeys } from "./offers.ts";

const flagIn = (key: string) => (key === "command" ? "-- <cmd...>" : owFlagOf(key));

const describedBy = Schema.decodeUnknownOption(Schema.Struct({ description: Schema.String }));

const flagLine = ([key, param]: readonly [string, unknown]) =>
	Option.map(describedBy(param), ({ description }) => `- \`${flagIn(key)}\`: ${description}`);

const flags = (tool: keyof typeof toolParams) => {
	const params: TObject = toolParams[tool];
	const lines = Arr.map(Rec.toEntries(params.properties), flagLine);

	return Arr.join([`The flags of \`ow ${tool}\`:`, ...Arr.getSomes(lines)], "\n");
};

const toolsBlock = Effect.fn("toolsBlock")(function* (level: 1 | 2 | 3, readOnly: boolean) {
	const common = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const delegate = canDelegate({ level, readOnly });

	const parts = [
		Str.trim(common),
		...(readOnly ? [] : ["`write` is `write_file` and `edit` is `edit_file`."]),
		flags("watch"),
		flags("serve"),
	];

	if (level === 1) {
		parts.push(
			"`ow select_work --folder <project/work> --mode <start|resume>` reads ~/.local/state/pi-agent/<project/work>/STATE.md. Only start allows a missing record.",
			bullets(workGuidelines),
		);
	}

	if (delegate) {
		const example = yield* agentFileText(`${import.meta.dirname}/root.md`);

		parts.push(Str.trim(example), flags("delegate"));
	}

	const tools = `<tools>\n${Arr.join(parts, "\n\n")}\n</tools>`;

	return delegate ? `<rules>\n${bullets(delegateGuidelines)}\n</rules>\n\n${tools}` : tools;
});

class PromptMismatch extends Schema.TaggedError<PromptMismatch, { readonly brand: unique symbol }>()("PromptMismatch", {
	message: Schema.String,
}) {}

const SkillRef = Schema.Struct({
	kind: Schema.Literal("skill"),
	name: Schema.NonEmptyString,
	path: Schema.NonEmptyString,
});

const primarySkills = Schema.fromJsonString(
	Schema.Struct({
		cwd: Schema.String,
		section: Schema.optional(Schema.NonEmptyString),
		skillRefs: Schema.Array(SkillRef),
	}),
);

export const agySkillEnv = Effect.fn("agySkillEnv")(function* (cwd: string, skills: ReadonlyArray<Skill>) {
	const section = Option.getOrUndefined(skillsSection(skills));
	const shown = Arr.filter(skills, (skill) => !skill.disableModelInvocation);
	const skillRefs = Arr.map(shown, ({ name, filePath }) => ({ kind: "skill" as const, name, path: filePath }));

	return {
		PI_AGY_PRIMARY_SKILLS: yield* Schema.encodeEffect(primarySkills)({ cwd, section, skillRefs }),
	};
});

const skillsOf = Effect.fn("skillsOf")(function* (cwd: string, resolved: string | undefined) {
	if (resolved === undefined) {
		return yield* PromptMismatch.make({ message: `Missing agy skills for ${cwd}.` });
	}

	const selected = yield* Schema.decodeEffect(primarySkills)(resolved);

	if (selected.cwd !== cwd) {
		return yield* PromptMismatch.make({ message: `Expected agy skills for ${cwd}, found ${selected.cwd}.` });
	}

	return selected;
});

const routing = Effect.fn("routing")(function* ({
	agentDir,
	cwd,
	env,
	role,
}: {
	readonly agentDir: string;
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly role: Role;
}) {
	const self = yield* selfFromEnv(env);

	if (role !== self.role) {
		return yield* PromptMismatch.make({ message: `Expected an agy ${role}, found ${self.role}.` });
	}

	if (self.role === "root") {
		const selected = yield* skillsOf(cwd, env["PI_AGY_PRIMARY_SKILLS"]);

		const system = yield* agentFileText(`${agentDir}/SYSTEM.md`).pipe(
			Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")),
		);

		return { ...selected, level: self.level, readOnly: false, preamble: primaryPreamble(system) };
	}

	const file = yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(env[PI_OWNED_WORK_BRIEF]);
	const brief = yield* readBriefFile(file);
	const agent = env[PI_OWNED_WORK_AGY_AGENT];
	const expected = brief.readOnly ? "pi-read-only" : "pi-worker";

	if (agent !== expected) {
		return yield* PromptMismatch.make({ message: `${file} requires ${expected}, found ${agent ?? "no agy agent"}.` });
	}

	return yield* readAgyContext({ brief: file, cwd, level: self.level, readOnly: brief.readOnly });
});

export const agyPromptOf = Effect.fn("agyPromptOf")(function* (input: Parameters<typeof routing>[0]) {
	const snapshot = yield* routing(input);
	const { preamble, section, level, readOnly } = snapshot;
	const tools = yield* toolsBlock(level, readOnly);

	yield* writeAgyOffers(input.env, input.role, guideKeys(snapshot));

	return Arr.join([preamble, tools, ...(section === undefined ? [] : [`<skills>\n${section}\n</skills>`])], "\n\n");
});
