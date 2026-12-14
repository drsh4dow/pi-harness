import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

import type { ConfirmMergeReply, ConfirmMergeTarget } from "#src/client/control-socket/index.ts";

interface Run {
	readonly id: number;
	readonly cancel: AbortController;
}

export interface Runs {
	active: Option.Option<Run>;
	lastId: number;
	closed: boolean;
	confirming: boolean;
}

export const noRuns = (): Runs => ({ active: Option.none(), lastId: 0, closed: false, confirming: false });

export const runEnded = (runs: Runs): void => {
	if (Option.isSome(runs.active)) {
		runs.active.value.cancel.abort();
	}

	runs.active = Option.none();
};

export const runStarted = (runs: Runs): void => {
	runEnded(runs);
	runs.lastId += 1;
	runs.active = Option.some({ id: runs.lastId, cancel: new AbortController() });
};

export const runsClosed = (runs: Runs): void => {
	runs.closed = true;
	runEnded(runs);
};

export type ConfirmContext = Pick<ExtensionContext, "mode" | "signal"> & {
	readonly ui: Pick<ExtensionContext["ui"], "input">;
};

export type ConfirmMerge = (target: ConfirmMergeTarget, peerGone: AbortSignal) => Effect.Effect<ConfirmMergeReply>;

const denied = (why: string): ConfirmMergeReply => ({ kind: "confirm-merge", decision: "denied", why });

const confirmed: ConfirmMergeReply = { kind: "confirm-merge", decision: "confirmed" };

interface Live {
	readonly mode: ExtensionContext["mode"];
	readonly signal: AbortSignal | undefined;
}

const liveOf = (ctx: ConfirmContext): Result.Result<Live, string> =>
	Result.try({
		try: () => ({ mode: ctx.mode, signal: ctx.signal }),
		catch: () => "this pi session was replaced or reloaded",
	});

interface Askable {
	readonly run: Run;
	readonly runSignal: AbortSignal;
}

const askableIn = (runs: Runs, ctx: ConfirmContext, peerGone: AbortSignal): Result.Result<Askable, string> =>
	Result.gen(function* () {
		if (runs.closed) {
			return yield* Result.fail("this pi session is closing");
		}

		const { mode, signal } = yield* liveOf(ctx);

		if (mode !== "tui") {
			return yield* Result.fail(`pi runs in ${mode} mode, and only a human at pi's terminal confirms a merge`);
		}

		if (Option.isNone(runs.active)) {
			return yield* Result.fail("pi runs no agent turn, so no turn of this session asked for the merge");
		}

		if (signal === undefined || signal.aborted) {
			return yield* Result.fail("pi's agent turn has no live signal");
		}

		if (peerGone.aborted) {
			return yield* Result.fail("the merge gate hung up");
		}

		if (runs.confirming) {
			return yield* Result.fail("another merge confirmation is open");
		}

		return { run: runs.active.value, runSignal: signal };
	});

const titleOf = (target: ConfirmMergeTarget) =>
	Arr.join(
		[
			`Confirm gh pr merge (${target.method}) for ${target.repo}#${String(target.number)}`,
			`URL: ${target.url}`,
			`Base: ${target.base}`,
			`Head: ${target.head}`,
			`Type ${String(target.number)} to merge (anything else or Escape cancels)`,
		],
		"\n",
	);

const answeredRefusal = (
	{
		runs,
		ctx,
		run,
		signal,
	}: { readonly runs: Runs; readonly ctx: ConfirmContext; readonly run: Run; readonly signal: AbortSignal },
	answer: Option.Option<string>,
	expected: string,
): Option.Option<string> => {
	if (runs.closed || signal.aborted) {
		return Option.some("the confirmation was cancelled: the gate hung up, the turn ended or pi closed");
	}

	const live = liveOf(ctx);

	if (Result.isFailure(live) || live.success.mode !== "tui") {
		return Option.some("pi left its terminal mode while it asked");
	}

	if (!Option.exists(runs.active, ({ id }) => id === run.id)) {
		return Option.some("the agent turn that asked for the merge ended");
	}

	return Option.contains(answer, expected) ? Option.none() : Option.some(`the human did not type ${expected}`);
};

const asked = (
	{ runs, ctx }: { readonly runs: Runs; readonly ctx: ConfirmContext },
	target: ConfirmMergeTarget,
	{ run, signal }: { readonly run: Run; readonly signal: AbortSignal },
) => {
	const expected = String(target.number);

	const input = Effect.tryPromise({
		try: () => ctx.ui.input(titleOf(target), expected, { signal, blockedKind: "permission" }),
		catch: () => "pi could not ask the human",
	});

	return Effect.match(input, {
		onFailure: denied,
		onSuccess: (answer) =>
			Option.match(answeredRefusal({ runs, ctx, run, signal }, Option.fromUndefinedOr(answer), expected), {
				onNone: () => confirmed,
				onSome: denied,
			}),
	});
};

export const confirmMergeIn =
	(confirming: { readonly runs: Runs; readonly ctx: ConfirmContext }): ConfirmMerge =>
	(target, peerGone) => {
		const { runs, ctx } = confirming;

		const opened = Effect.sync(() => {
			const askable = askableIn(runs, ctx, peerGone);

			if (Result.isSuccess(askable)) {
				runs.confirming = true;
			}

			return askable;
		});

		return Effect.acquireUseRelease(
			opened,
			Result.match({
				onFailure: (why) => Effect.succeed(denied(why)),
				onSuccess: ({ run, runSignal }) =>
					asked(confirming, target, { run, signal: AbortSignal.any([peerGone, run.cancel.signal, runSignal]) }),
			}),
			(askable) =>
				Effect.sync(() => {
					if (Result.isSuccess(askable)) {
						runs.confirming = false;
					}
				}),
		);
	};
