import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import type { TObject } from "typebox";

import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import { owFlagOf } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF, SkillRef, agentFileText, readAgyContext, readBriefFile } from "#src/client/pi/index.ts";
import { type Role, canDelegate, delegateGuidelines, selfFromEnv, toolParams } from "#src/features/owned-work/index.ts";
import { capturedSkills, preambleOf, snapshotOf, visibleSkillRefs } from "#src/features/prompt/compose.ts";
import { indexes } from "#src/features/prompt/indexes.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { xmlText } from "#src/features/prompt/xml.ts";
import { workGuidelines } from "#src/features/state-folder/index.ts";
import { guideKeys } from "./offers.ts";

const toolText = (text: string) => xmlText(Str.replaceAll(/`|#{2,3} /gu, "")(text));

const guidelines = (lines: ReadonlyArray<string>) => Arr.join(Arr.map(lines, toolText), "\n");

const flagIn = (key: string) => (key === "command" ? "-- <cmd...>" : owFlagOf(key));

const describedBy = Schema.decodeUnknownOption(Schema.Struct({ description: Schema.String }));

const flagLine = ([key, param]: readonly [string, unknown]) =>
	Option.map(describedBy(param), ({ description }) => toolText(`${flagIn(key)}: ${description}`));

const flags = (tool: keyof typeof toolParams) => {
	const params: TObject = toolParams[tool];
	const lines = Arr.map(Rec.toEntries(params.properties), flagLine);

	return `<flags command="ow ${tool}">\n${Arr.join(Arr.getSomes(lines), "\n")}\n</flags>`;
};

const toolsBlock = Effect.fn("toolsBlock")(function* (level: 1 | 2 | 3, readOnly: boolean) {
	const common = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const delegate = canDelegate({ level, readOnly });

	const parts = [
		Str.trim(common),
		...(readOnly ? [] : ["<editing>Use write_file for write and edit_file for edit.</editing>"]),
		flags("watch"),
		flags("serve"),
	];

	if (level === 1) {
		parts.push(
			"<select_work>",
			xmlText(
				"Run ow select_work --folder <project/work> --mode <start|resume> to read ~/.local/state/pi-agent/<project/work>/STATE.md. Only start allows a missing file.",
			),
			guidelines(workGuidelines),
			"</select_work>",
		);
	}

	if (delegate) {
		const example = yield* agentFileText(`${import.meta.dirname}/root.md`);

		parts.push(Str.trim(example), flags("delegate"));
	}

	const tools = `<tools>\n${Arr.join(parts, "\n")}\n</tools>`;

	return delegate ? `<rules>\n${guidelines(delegateGuidelines)}\n</rules>\n\n${tools}` : tools;
});

class PromptMismatch extends Schema.TaggedError<PromptMismatch, { readonly brand: unique symbol }>()("PromptMismatch", {
	message: Schema.String,
}) {}

const primarySkills = Schema.fromJsonString(
	Schema.Struct({
		cwd: Schema.String,
		preamble: Schema.NonEmptyString,
		section: Schema.optional(Schema.NonEmptyString),
		skillRefs: Schema.Array(SkillRef),
	}),
);

const primaryPreamble = Effect.fn("primaryPreamble")(function* (agentDir: string) {
	const system = yield* agentFileText(`${agentDir}/SYSTEM.md`).pipe(
		Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")),
	);

	const guides = yield* indexes(agentDir);

	return preambleOf({ system, guides, worker: false });
});

export const agySkillEnv = Effect.fn("agySkillEnv")(function* (
	agentDir: string,
	options: Parameters<typeof capturedSkills>[0],
) {
	const snapshot = snapshotOf(options);
	const skills = capturedSkills(options);

	const selected = {
		cwd: options.cwd,
		preamble: snapshot?.preamble ?? (yield* primaryPreamble(agentDir)),
		section: Option.getOrUndefined(snapshot?.skillsSection ?? skillsSection(skills)),
		skillRefs: snapshot?.skillRefs ?? visibleSkillRefs(skills),
	};

	return { PI_AGY_PRIMARY_SKILLS: yield* Schema.encodeEffect(primarySkills)(selected) };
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

		return { ...selected, level: self.level, readOnly: false };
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

	const prompt = Arr.join(
		[preamble, tools, ...(section === undefined ? [] : [`<skills>\n${section}\n</skills>`])],
		"\n\n",
	);

	return { prompt, keys: guideKeys(snapshot) };
});
