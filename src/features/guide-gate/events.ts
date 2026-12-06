import type { ToolCall } from "@earendil-works/pi-ai";
import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

type Trigger =
	| { readonly kind: "call"; readonly pattern: RegExp }
	| { readonly kind: "edit"; readonly pattern: RegExp }
	| { readonly kind: "group"; readonly size: number };

export interface GuideEvent {
	readonly name: string;
	readonly guides: ReadonlyArray<string>;
	readonly trigger: Trigger;
	readonly blocks: boolean;
}

export interface Call {
	readonly tool: string;
	readonly argsJson: string;
	readonly path: string | undefined;
}

export interface DelegateCall {
	readonly role: string | undefined;
	readonly group: string | undefined;
	readonly continues: boolean;
}

type Args = ToolCallEvent["input"] | ToolCall["arguments"];

const call = (pattern: RegExp): Trigger => ({ kind: "call", pattern });
const edit = (pattern: RegExp): Trigger => ({ kind: "edit", pattern });

const testFile =
	/\.(?:test|spec)\.[cm]?[jt]sx?$|_test\.(?:go|py)$|(?:^|\/)test_[^/]+\.py$|(?:^|\/)(?:__tests__|tests?)\//u;

export const guideEvents: ReadonlyArray<GuideEvent> = [
	{
		name: "git commit",
		guides: ["writing-good-commits", "code-simplification"],
		trigger: call(/git (?:-C \S+ )?commit\b/u),
		blocks: true,
	},
	{
		name: "create a PR",
		guides: ["opening-a-pr", "writing-good-prs", "no-comments"],
		trigger: call(/gh pr create\b|publish-pr\.ts\\?"?\s+create\b/u),
		blocks: true,
	},
	{
		name: "create a ticket",
		guides: ["writing-good-tickets"],
		trigger: call(/gh issue create\b|(?:create|save)_issue\b/u),
		blocks: false,
	},
	{
		name: "edit a migration or schema",
		guides: ["blast-radius"],
		trigger: edit(/\/migrations?\/|\.sql$|schema\.(?:ts|prisma)$/u),
		blocks: true,
	},
	{
		name: "edit .ts",
		guides: ["typescript-best-practices", "type-system-discipline", "model-the-domain"],
		trigger: edit(/\.tsx?$/u),
		blocks: true,
	},
	{ name: "edit a test", guides: ["test-behavior-not-implementation"], trigger: edit(testFile), blocks: true },
	{ name: "edit GLOSSARY", guides: ["domain-modeling"], trigger: edit(/GLOSSARY[^/]*\.md$/u), blocks: false },
	{ name: "edit an ADR", guides: ["documentation-and-adrs"], trigger: edit(/\/adr\/[^/]+\.md$/u), blocks: false },
	{ name: "group of 3+ leaves", guides: ["swarm"], trigger: { kind: "group", size: 3 }, blocks: true },
	{
		name: "local media in a PR or issue",
		guides: ["dumpfile"],
		trigger: call(
			/gh (?:pr|issue) (?:create|comment|edit)\b[\s\S]*?(?:!\[[^\]]*\]\(|<(?:img|video)\b[^>]*?\bsrc=\\*["']?)(?!https?:|\/\/)[^\s"'()<>\\]+\.(?:png|gif|jpe?g|webp|mp4|webm|mov)\b/iu,
		),
		blocks: true,
	},
];

const callTools = new Set(["bash", "codemode", "watch", "serve", "write"]);

const codemodeEdit = /tools\.(?:edit|write)\(\{\s*\\?"?path\\?"?:\s*[\\"'`]+(?<path>[^"'`\\]+)/gu;

const jsonOf = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

export const stringArg = (key: string) => {
	const decode = Schema.decodeUnknownOption(Schema.Struct({ [key]: Schema.String }));

	return (args: Args) => Option.getOrUndefined(Option.flatMapNullishOr(decode(args), (found) => found[key]));
};

const pathOf = stringArg("path");
const roleOf = stringArg("role");
const groupOf = stringArg("group");
const continuesOf = Schema.decodeUnknownOption(Schema.Struct({ continues: Schema.optional(Schema.Unknown) }));

export const callOf = ({ tool, args }: { readonly tool: string; readonly args: Args }): Call => ({
	tool,
	argsJson: Option.getOrElse(jsonOf(args), () => "{}"),
	path: pathOf(args),
});

export const delegateCallOf = (args: Args): DelegateCall => ({
	role: roleOf(args),
	group: groupOf(args),
	continues: Option.exists(
		continuesOf(args),
		({ continues }) => continues !== undefined && continues !== null && continues !== "",
	),
});

export const editedPaths = ({ tool, argsJson, path }: Call) => {
	if (tool === "edit" || tool === "write") {
		return [path ?? ""];
	}

	return tool === "codemode"
		? Arr.map([...Str.matchAll(codemodeEdit)(argsJson)], (match) => match.groups?.["path"] ?? "")
		: [];
};

const fires = (trigger: Trigger, each: Call, paths: ReadonlyArray<string>) => {
	if (trigger.kind === "call") {
		return callTools.has(each.tool) && trigger.pattern.test(each.argsJson);
	}

	return trigger.kind === "edit" && Arr.some(paths, (path) => trigger.pattern.test(path));
};

export const firedBy = (each: Call): ReadonlyArray<GuideEvent> => {
	const paths = editedPaths(each);

	return Arr.filter(guideEvents, ({ trigger }) => fires(trigger, each, paths));
};

export const startedLeafGroup = ({ role, group, continues }: DelegateCall) =>
	role === "leaf" && !continues && group !== undefined && group !== "" ? Option.some(group) : Option.none<string>();

export const firedByDelegates = (calls: ReadonlyArray<DelegateCall>): ReadonlyArray<GuideEvent> => {
	const sizes = new Map<string, number>();

	for (const group of Arr.getSomes(Arr.map(calls, startedLeafGroup))) {
		sizes.set(group, (sizes.get(group) ?? 0) + 1);
	}

	const largest = Math.max(0, ...sizes.values());

	return Arr.filter(guideEvents, ({ trigger }) => trigger.kind === "group" && largest >= trigger.size);
};
