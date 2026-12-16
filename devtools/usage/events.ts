import type { ToolCall } from "@earendil-works/pi-ai";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export interface GuideEvent {
	readonly name: string;
	readonly guide: string;
	readonly pattern: RegExp;
}

export interface Call {
	readonly tool: string;
	readonly argsJson: string;
	readonly path: string | undefined;
}

type Args = ToolCall["arguments"];

export const guideEvents: ReadonlyArray<GuideEvent> = [
	{
		name: "git commit",
		guide: "writing-good-commits",
		pattern: /git (?:-C \S+ )?commit\b/u,
	},
	{
		name: "create a ticket",
		guide: "writing-good-tickets",
		pattern: /gh issue create\b|(?:create|save)_issue\b/u,
	},
];

const callTools = new Set(["bash", "codemode", "watch", "serve", "write"]);

const codemodeEdit = /tools\.(?:edit|write)\(\{\s*\\?"?path\\?"?:\s*[\\"'`]+(?<path>[^"'`\\]+)/gu;

const jsonOf = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

export const stringArg = (key: string) => {
	const decode = Schema.decodeUnknownOption(Schema.Struct({ [key]: Schema.String }));

	return (args: Args) =>
		decode(args).pipe(
			Option.flatMapNullishOr((found) => found[key]),
			Option.getOrUndefined,
		);
};

const pathOf = stringArg("path");

export const callOf = ({ tool, args }: { readonly tool: string; readonly args: Args }): Call => ({
	tool,
	argsJson: Option.getOrElse(jsonOf(args), () => "{}"),
	path: pathOf(args),
});

export const editedPaths = ({ tool, argsJson, path }: Call) => {
	if (tool === "edit" || tool === "write") {
		return [path ?? ""];
	}

	return tool === "codemode"
		? Arr.map([...Str.matchAll(codemodeEdit)(argsJson)], (match) => match.groups?.["path"] ?? "")
		: [];
};

export const firedBy = ({ tool, argsJson }: Call): ReadonlyArray<GuideEvent> =>
	callTools.has(tool) ? Arr.filter(guideEvents, ({ pattern }) => pattern.test(argsJson)) : [];
