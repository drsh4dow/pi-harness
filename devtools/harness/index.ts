import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Predicate from "effect/Predicate";
import type * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";

export const harnessEntries = (gitignore: string): ReadonlyArray<string> =>
	Arr.flatMap(Str.split(gitignore, "\n"), (line) => {
		const shipped = /^!\/agent\/(?<entry>[^/]+)\/?$/u.exec(line)?.groups?.["entry"];

		return shipped === undefined ? [] : [shipped];
	});

const isPackageBin = (folder: string) => /\/node_modules\/\.bin\/?$/u.test(folder);

export const withoutPackageBins = (env: Readonly<Record<string, string>>) => ({
	...env,
	PATH: Arr.join(
		Arr.filter(Str.split(env["PATH"] ?? "", ":"), (folder) => !isPackageBin(folder)),
		":",
	),
});

export class UsageError extends Schema.TaggedError<UsageError, { readonly brand: unique symbol }>()("UsageError", {
	message: Schema.String,
}) {}

export const stopped = (error: { readonly message: string }) => Effect.as(Console.error(error.message), 2);

export const exitCode =
	(failure: number): Runtime.Teardown =>
	(exit, onExit) => {
		if (Exit.isSuccess(exit)) {
			onExit(Predicate.isNumber(exit.value) ? exit.value : failure);
		} else {
			onExit(Cause.hasInterruptsOnly(exit.cause) ? 130 : failure);
		}
	};

export const runMain = <Value, Err>({
	program,
	failure,
	disableErrorReporting = false,
}: {
	readonly program: Effect.Effect<Value, Err, NodeServices.NodeServices | Scope.Scope>;
	readonly failure: number;
	readonly disableErrorReporting?: boolean;
}) => {
	NodeRuntime.runMain(program.pipe(Effect.scoped, Effect.provide(NodeServices.layer)), {
		disableErrorReporting,
		teardown: exitCode(failure),
	});
};
