import { isToolCallEventType, type ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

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

export const publishes = (event: ToolCallEvent) => {
	if (isToolCallEventType("bash", event)) {
		return runsPublish(event.input.command);
	}

	return (
		event.toolName === "codemode" &&
		Option.exists(codeOf(event.input), ({ code }) => Arr.some(commandsIn(code), runsPublish))
	);
};
