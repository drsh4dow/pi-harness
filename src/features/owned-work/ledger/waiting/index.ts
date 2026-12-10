import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { Groups } from "#src/features/owned-work/ledger/groups/index.ts";
import { waking } from "#src/features/owned-work/ledger/lifetime/index.ts";
import { Out } from "#src/features/owned-work/ledger/out/index.ts";
import { Draft, type LedgerState, type Step, type Woke } from "#src/features/owned-work/step.ts";
import { type LedgerError, RepeatWait, type Settled, type WorkRef } from "#src/features/owned-work/work.ts";

type WaitScope = Option.Option<ReadonlyArray<WorkRef>>;

export interface Waited {
	readonly results: ReadonlyArray<Settled>;
	readonly running: ReadonlyArray<WorkRef>;
}

export interface Peeked {
	readonly ready: ReadonlyArray<WorkRef>;
	readonly running: ReadonlyArray<WorkRef>;
}

const withinScope =
	(scope: WaitScope) =>
	(ref: WorkRef): boolean =>
		Option.match(scope, { onNone: () => true, onSome: (refs) => refs.includes(ref) });

const over = (state: LedgerState, scope: WaitScope): boolean => {
	const within = withinScope(scope);
	const settled = Arr.some(Draft.deliverable(Draft.of(state), within), (work) => !Draft.isServe(work));

	return settled || !Arr.some(waking(state), within);
};

const sameRunning = Arr.makeEquivalence(Str.Equivalence);

const repeated = (state: LedgerState, scope: WaitScope): Option.Option<LedgerError> =>
	state.timedOutWait.pipe(
		Option.filter((last) => sameRunning(last.running, waking(state)) && !over(state, scope)),
		Option.map(({ running }) => RepeatWait.make({ running })),
	);

const refused = (state: LedgerState, scope: WaitScope): Option.Option<LedgerError> =>
	Option.flatMap(scope, (refs) => Arr.findFirst(refs, (ref) => Groups.refused(Draft.of(state), ref))).pipe(
		Option.orElse(() => repeated(state, scope)),
	);

const waitEnded = (state: LedgerState, timedOut: boolean): Woke => {
	const draft = Draft.of(state);

	draft.timedOutWait = timedOut ? Option.some({ running: waking(state) }) : Option.none();

	return Draft.woke(draft);
};

const take = (state: LedgerState, scope: WaitScope): Step<Waited> => {
	const draft = Draft.of(state);
	const results = Draft.takeWithJob(draft);

	return Draft.finish(draft, { results, running: Arr.filter(waking(state), withinScope(scope)) });
};

const peek = (state: LedgerState, scope: WaitScope): Peeked => {
	const { results, running } = take(state, scope).reply;

	return { ready: Arr.map(results, ({ ref }) => ref), running };
};

export type Wait<Reply = Waited> = (scope: WaitScope, stop: Effect.Effect<void>) => Effect.Effect<Reply, LedgerError>;

const waitOn =
	<Reply>(
		state: SubscriptionRef.SubscriptionRef<LedgerState>,
		replyIn: (scope: WaitScope) => Effect.Effect<Reply>,
	): Wait<Reply> =>
	(scope, stop) =>
		Effect.gen(function* () {
			const current = yield* SubscriptionRef.get(state);
			const problem = refused(current, scope);

			if (Option.isSome(problem)) {
				return yield* problem.value;
			}

			const ended = SubscriptionRef.changes(state).pipe(
				Stream.filter((latest) => over(latest, scope)),
				Stream.runHead,
				Effect.asVoid,
			);

			yield* Effect.raceFirst(ended, stop);

			return yield* Effect.uninterruptible(replyIn(scope));
		});

const messageQueued = (ctx: Pick<ExtensionContext, "hasPendingMessages">): Effect.Effect<void> =>
	Effect.suspend(() =>
		ctx.hasPendingMessages()
			? Effect.void
			: Duration.millis(250).pipe(Effect.sleep, Effect.andThen(messageQueued(ctx))),
	);

const aborted = (signal: AbortSignal | undefined): Effect.Effect<void> =>
	signal === undefined
		? Effect.never
		: Effect.callback((resume) => {
				const stopped = () => {
					resume(Effect.void);
				};

				signal.addEventListener("abort", stopped, { once: true });

				if (signal.aborted) {
					stopped();
				}

				return Effect.sync(() => {
					signal.removeEventListener("abort", stopped);
				});
			});

const stop = ({
	after,
	signal,
	ctx,
}: {
	readonly after: Duration.Duration;
	readonly signal: AbortSignal | undefined;
	readonly ctx: Pick<ExtensionContext, "hasPendingMessages">;
}): Effect.Effect<void> => Effect.raceAll([Effect.sleep(after), messageQueued(ctx), aborted(signal)]);

const runningNote = (running: ReadonlyArray<WorkRef>) =>
	`${Arr.join(running, ", ")} still run. End your turn and each result wakes you.`;

const messageNote =
	"A message from the human is queued. If it does not follow this reply, end your turn to receive it.";

const notesOf = ({ results, running }: Waited, messagePending: boolean): Array<string> => {
	const notes = messagePending ? [messageNote] : [];

	if (Arr.isReadonlyArrayNonEmpty(running)) {
		return [runningNote(running), ...notes];
	}

	return Arr.isReadonlyArrayNonEmpty(results)
		? notes
		: ["No result waits, and nothing you waited for runs.", ...notes];
};

const reply = (waited: Waited, messagePending: boolean) =>
	Effect.map(
		Effect.forEach(waited.results, (settled) => Out.text(Out.result(settled))),
		(texts) => ({
			content: Arr.map([...texts, ...notesOf(waited, messagePending)], (text) => ({ type: "text" as const, text })),
			details: { results: Arr.map(waited.results, Out.result), running: waited.running },
			isError: false,
		}),
	);

const readyNote = (ready: ReadonlyArray<WorkRef>) =>
	`${Arr.join(ready, ", ")} settled, and each result reaches you once you end your turn.`;

const peekNotes = ({ ready, running }: Peeked, messagePending: boolean): Array<string> =>
	Arr.isReadonlyArrayNonEmpty(ready)
		? [
				readyNote(ready),
				...(Arr.isReadonlyArrayNonEmpty(running) ? [runningNote(running)] : []),
				...(messagePending ? [messageNote] : []),
			]
		: notesOf({ results: [], running }, messagePending);

const peekOut = (peeked: Peeked, messagePending: boolean) => ({
	...peeked,
	messagePending,
	note: Arr.join(peekNotes(peeked, messagePending), " "),
});

export const Waiting = { take, peek, waitOn, waitEnded, stop, reply, peekOut };
