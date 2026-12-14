import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { PreToolUseInput } from "./hook.ts";

export interface PiCall {
	readonly toolName: "bash";
	readonly input: { readonly command: string };
}

type ToolCall = PreToolUseInput["toolCall"];

const RunCommand = Schema.Struct({ CommandLine: Schema.String });

const decodeRunCommand = Schema.decodeUnknownEffect(RunCommand);

export const piCallOf = ({ name, args }: ToolCall): Effect.Effect<Option.Option<PiCall>, Schema.SchemaError> => {
	if (name !== "run_command") {
		return Effect.succeedNone;
	}

	return Effect.map(decodeRunCommand(args), ({ CommandLine }) =>
		Option.some({ toolName: "bash", input: { command: CommandLine } }),
	);
};
