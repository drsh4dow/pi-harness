import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export interface ToolUse {
	readonly toolName: string;
	readonly input: unknown;
}

const gitGlobals = String.raw`(?:\s+(?:-C\s+\S+|-c\s+\S+|--no-pager))*`;

const publishCommand = String.raw`(?:git${gitGlobals}\s+(?:commit|push)|gh\s+pr\s+(?:create|merge))`;

const segmentStart = String.raw`(?:^|[;&|\n(])\s*(?:[A-Za-z_]\w*=\S*\s+)*`;

const commandEnd = String.raw`(?=$|[\s;&|)])`;

const publishPattern = new RegExp(`${segmentStart}${publishCommand}${commandEnd}`, "u");

const quoted = /'[^']*'|"(?:\\.|[^"\\])*"/gu;

const runsPublish = (command: string) => publishPattern.test(Str.replaceAll(quoted, "''")(command));

const commandValue =
	/(?<![\w$])["']?command["']?\s*:\s*(?:"(?<double>(?:\\.|[^"\\])*)"|'(?<single>(?:\\.|[^'\\])*)'|`(?<backtick>(?:\\.|[^`\\])*)`)/gu;

const unescaped = (text: string) =>
	Str.replaceAll(/\\(?<char>.)/gsu, "$<char>")(Str.replaceAll(String.raw`\n`, "\n")(text));

const commandsIn = (code: string) =>
	Arr.map([...Str.matchAll(commandValue)(code)], ({ groups }) =>
		unescaped(groups?.["double"] ?? groups?.["single"] ?? groups?.["backtick"] ?? ""),
	);

const codeOf = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

const commandOf = Schema.decodeUnknownOption(Schema.Struct({ command: Schema.String }));

export const publishes = ({ toolName, input }: ToolUse) => {
	if (toolName === "bash") {
		return Option.exists(commandOf(input), ({ command }) => runsPublish(command));
	}

	return (
		toolName === "codemode" && Option.exists(codeOf(input), ({ code }) => Arr.some(commandsIn(code), runsPublish))
	);
};
