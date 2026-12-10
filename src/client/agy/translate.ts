import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import type { PreToolUseInput } from "./hook.ts";

interface PiEdit {
	readonly oldText: string;
	readonly newText: string;
}

export type PiCall =
	| { readonly toolName: "write"; readonly input: { readonly path: string; readonly content: string } }
	| { readonly toolName: "edit"; readonly input: { readonly path: string; readonly edits: ReadonlyArray<PiEdit> } }
	| { readonly toolName: "bash"; readonly input: { readonly command: string } };

type ToolCall = PreToolUseInput["toolCall"];

type Translation = (args: ToolCall["args"]) => Effect.Effect<PiCall, Schema.SchemaError>;

const translated =
	<Args>(schema: Schema.Decoder<Args>, toPi: (args: Args) => PiCall): Translation =>
	(args) =>
		Effect.map(Schema.decodeEffect(schema)(args), toPi);

const AgyEdit = Schema.Struct({ Target: Schema.String, Replacement: Schema.String });

const piEditOf = ({ Target, Replacement }: typeof AgyEdit.Type): PiEdit => ({ oldText: Target, newText: Replacement });

const EditFile = Schema.Union([
	Schema.Struct({ Path: Schema.String, ...AgyEdit.fields }),
	Schema.Struct({ Path: Schema.String, Edits: Schema.Array(AgyEdit) }),
]);

const translations = {
	write_file: translated(Schema.Struct({ Path: Schema.String, Content: Schema.String }), ({ Path, Content }) => ({
		toolName: "write",
		input: { path: Path, content: Content },
	})),
	edit_file: translated(EditFile, (args) => ({
		toolName: "edit",
		input: { path: args.Path, edits: "Edits" in args ? Arr.map(args.Edits, piEditOf) : [piEditOf(args)] },
	})),
	run_command: translated(Schema.Struct({ CommandLine: Schema.String }), ({ CommandLine }) => ({
		toolName: "bash",
		input: { command: CommandLine },
	})),
} satisfies Readonly<Record<string, Translation>>;

export const piCallOf = ({ name, args }: ToolCall): Effect.Effect<Option.Option<PiCall>, Schema.SchemaError> =>
	Rec.get<string, Translation>(translations, name).pipe(
		Option.map((translate) => translate(args)),
		Effect.transposeOption,
	);
