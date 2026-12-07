import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import type { PreToolUseInput } from "#src/client/agy/index.ts";

export type PiCall =
	| { readonly toolName: "write"; readonly input: { readonly path: string; readonly content: string } }
	| {
			readonly toolName: "edit";
			readonly input: {
				readonly path: string;
				readonly edits: ReadonlyArray<{ readonly oldText: string; readonly newText: string }>;
			};
	  }
	| { readonly toolName: "bash"; readonly input: { readonly command: string } }
	| { readonly toolName: "read"; readonly input: { readonly path: string } };

type ToolCall = PreToolUseInput["toolCall"];

type Translation = (args: ToolCall["args"]) => Effect.Effect<PiCall, Schema.SchemaError>;

const translated =
	<Args>(schema: Schema.Decoder<Args>, toPi: (args: Args) => PiCall): Translation =>
	(args) =>
		Effect.map(Schema.decodeEffect(schema)(args), toPi);

const translations = {
	write_file: translated(Schema.Struct({ Path: Schema.String, Content: Schema.String }), ({ Path, Content }) => ({
		toolName: "write",
		input: { path: Path, content: Content },
	})),
	edit_file: translated(
		Schema.Struct({ Path: Schema.String, Target: Schema.String, Replacement: Schema.String }),
		({ Path, Target, Replacement }) => ({
			toolName: "edit",
			input: { path: Path, edits: [{ oldText: Target, newText: Replacement }] },
		}),
	),
	run_command: translated(Schema.Struct({ CommandLine: Schema.String }), ({ CommandLine }) => ({
		toolName: "bash",
		input: { command: CommandLine },
	})),
	read_file: translated(Schema.Struct({ Path: Schema.String }), ({ Path }) => ({
		toolName: "read",
		input: { path: Path },
	})),
} satisfies Readonly<Record<string, Translation>>;

export const piCallOf = ({ name, args }: ToolCall): Effect.Effect<Option.Option<PiCall>, Schema.SchemaError> =>
	Effect.transposeOption(Option.map(Rec.get<string, Translation>(translations, name), (translate) => translate(args)));
