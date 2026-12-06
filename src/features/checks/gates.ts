import type * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export type CheckInputs = Arr.NonEmptyReadonlyArray<string>;

const withCheckInputs = Schema.fromJsonString(
	Schema.Struct({ checkInputs: Schema.Record(Schema.String, Schema.Unknown) }),
);

const paths = Schema.Array(Schema.String);

const withCheckScript = Schema.fromJsonString(Schema.Struct({ scripts: Schema.Struct({ check: Schema.String }) }));

const parallelGates = /^bun run --parallel(?<names>(?: [\w:.][\w:.-]*)+)$/u;

const scriptOf = (command: ReadonlyArray<string>) => {
	const [runner, run, script, ...rest] = command;

	return runner === "bun" && run === "run" && script !== undefined && rest.length === 0
		? Option.some(script)
		: Option.none();
};

export const checkInputsOf =
	(command: ReadonlyArray<string>) =>
	(packageJson: string): Option.Option<CheckInputs> =>
		Option.gen(function* () {
			const script = yield* scriptOf(command);
			const { checkInputs } = yield* Schema.decodeOption(withCheckInputs)(packageJson);
			const listed = yield* Schema.decodeUnknownOption(paths)(checkInputs[script]);

			return ["package.json", ...listed] satisfies CheckInputs;
		});

export const checkGatesOf =
	(command: ReadonlyArray<string>) =>
	(packageJson: string): Option.Option<Arr.NonEmptyReadonlyArray<string>> =>
		Option.gen(function* () {
			yield* Option.filter(scriptOf(command), (script) => script === "check");

			const { scripts } = yield* Schema.decodeOption(withCheckScript)(packageJson);
			const { groups } = yield* Str.match(parallelGates)(scripts.check);

			return Str.split(Str.trim(groups?.["names"] ?? ""), " ");
		});
