import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Redacted from "effect/Redacted";
import type * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";
import { git } from "#src/client/git/index.ts";
import type { GitError } from "#src/client/git/index.ts";
import { fields, viewOf } from "./view.ts";
import type { PrView } from "./view.ts";

export type { PrView, Review, ReviewDecision } from "./view.ts";

export interface StackMember {
	readonly number: string;
	readonly state: string;
}

export class GhError extends Schema.TaggedError<GhError, { readonly brand: unique symbol }>()("GhError", {
	args: Schema.Array(Schema.String),
	why: Schema.String,
}) {}

const transientWhy = /HTTP 50[234]\b|^[A-Z][a-z]+ "https?:\/\/[^"]+": |^error connecting to |[Tt]ime(?:d )?out/mu;

export const isTransient = ({ why }: GhError) => transientWhy.test(why);

export class Gh extends Context.Service<
	Gh,
	{
		readonly view: (pr: string) => Effect.Effect<PrView, GhError>;
		readonly patchId: (pr: string) => Effect.Effect<string, GhError>;
		readonly stackOf: (ceiling: string) => Effect.Effect<ReadonlyArray<StackMember>, GhError>;
	}
>()("pi-harness/client/github/gh/Gh") {}

const gh = (args: ReadonlyArray<string>) =>
	stdoutOf({
		command: ChildProcess.make("gh", args, { stdin: Stream.empty }),
		failed: (why) => GhError.make({ args: ["gh", ...args], why }),
	});

const asGhError = ({ args, why }: GitError) => GhError.make({ args, why });

export const patchIdOf = (diff: string) =>
	git({ args: ["patch-id", "--verbatim"], input: diff }).pipe(
		Effect.mapBoth({
			onFailure: asGhError,
			onSuccess: (line) => Arr.headNonEmpty(Str.split(Str.trim(line), " ")),
		}),
		Effect.filterOrFail(Str.isNonEmpty, () => GhError.make({ args: ["git", "patch-id"], why: "the diff is empty" })),
	);

const Stack = Schema.Struct({
	pull_requests: Schema.Array(Schema.Struct({ number: Schema.Finite, state: Schema.String })),
});

const decodeStack = Schema.decodeUnknownResult(Schema.fromJsonString(Stack));

const decodeStacks = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Array(Stack)));

const membersOf = ({ pull_requests }: typeof Stack.Type): ReadonlyArray<StackMember> =>
	Arr.map(pull_requests, ({ number, state }) => ({ number: String(number), state }));

const json = <Value>(args: ReadonlyArray<string>, decode: (stdout: string) => Result.Result<Value, Error>) =>
	Effect.flatMap(gh(args), (stdout) =>
		decode(stdout).pipe(
			Effect.fromResult,
			Effect.mapError(({ message }) => GhError.make({ args: ["gh", ...args], why: message })),
		),
	);

const view = (pr: string) =>
	Effect.flatMap(gh(["pr", "view", pr, "--json", fields]), (stdout) =>
		viewOf(stdout).pipe(
			Effect.fromResult,
			Effect.mapError((why) => GhError.make({ args: ["gh", "pr", "view", pr], why })),
		),
	);

const mergeBaseAndHeadOf = (pr: string) =>
	Effect.gen(function* () {
		const { repo, url, head } = yield* view(pr);
		const base = yield* Effect.map(gh(["pr", "view", pr, "--json", "baseRefOid", "--jq", ".baseRefOid"]), Str.trim);
		const compare = `repos/${repo}/compare/${base}...${head}`;
		const mergeBase = yield* Effect.map(gh(["api", compare, "--jq", ".merge_base_commit.sha"]), Str.trim);

		return { remote: Str.replace(/\/pull\/\d+$/u, ".git")(url), mergeBase, head };
	});

const auth = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];

const fetchedDiff = (pr: string) =>
	Effect.gen(function* () {
		const { remote, mergeBase, head } = yield* mergeBaseAndHeadOf(pr);

		const dir = yield* Effect.flatMap(FileSystem.FileSystem, (fs) =>
			Effect.mapError(fs.makeTempDirectoryScoped(), ({ message }) =>
				GhError.make({ args: ["mktemp"], why: message }),
			),
		);

		const gitIn = (args: ReadonlyArray<string>) => Effect.mapError(git({ args: ["-C", dir, ...args] }), asGhError);

		yield* gitIn(["init", "-q", "--bare"]);
		yield* gitIn([...auth, "fetch", "-q", "--depth=1", "--no-tags", remote, mergeBase, head]);

		return yield* gitIn(["diff-tree", "-p", "-M", "--full-index", mergeBase, head]);
	}).pipe(Effect.scoped);

const tooLarge = ({ why }: GhError) => Str.includes("PullRequest.diff too_large")(why);

const patchId = (pr: string) =>
	gh(["pr", "diff", pr]).pipe(
		Effect.catchIf(tooLarge, () => fetchedDiff(pr)),
		Effect.flatMap(patchIdOf),
	);

const stackOf = (ceiling: string) => {
	const stacks = "repos/{owner}/{repo}/stacks";
	const byNumber = json(["api", `${stacks}/${ceiling}`], decodeStack);

	return json(["api", `${stacks}?pull_request=${ceiling}`], decodeStacks).pipe(
		Effect.flatMap((found) => Option.match(Arr.head(found), { onNone: () => byNumber, onSome: Effect.succeed })),
		Effect.map(membersOf),
	);
};

type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem;

export const ghLayer: Layer.Layer<Gh, never, Services> = Effect.context<Services>().pipe(
	Effect.map((context) =>
		Gh.of({
			view: (pr) => Effect.provide(view(pr), context),
			patchId: (pr) => Effect.provide(patchId(pr), context),
			stackOf: (ceiling) => Effect.provide(stackOf(ceiling), context),
		}),
	),
	Layer.effect(Gh),
);

const tokenOf = (out: string) => Option.liftPredicate(Str.trim(out), Str.isNonEmpty).pipe(Option.map(Redacted.make));

export const authToken: Effect.Effect<
	Option.Option<Redacted.Redacted>,
	never,
	ChildProcessSpawner.ChildProcessSpawner
> = Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
	spawner.string(ChildProcess.make("gh", ["auth", "token"])),
).pipe(Effect.map(tokenOf), Effect.orElseSucceed(Option.none));
