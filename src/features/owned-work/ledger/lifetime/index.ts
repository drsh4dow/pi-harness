import * as Arr from "effect/Array";
import * as Duration from "effect/Duration";
import * as Option from "effect/Option";

import type { StagedTarget } from "#src/client/pi/index.ts";
import { Command, Draft, type LedgerState, type Woke } from "#src/features/owned-work/step.ts";
import {
	type LiveWork,
	type MonotonicNanos,
	NameTaken,
	StartRequest,
	Work,
	type WorkRef,
	whoOf,
} from "#src/features/owned-work/work.ts";

export const deadlineOf = (work: Work): Option.Option<Duration.Duration> =>
	Work.$is("Watch")(work) ? work.deadline : Option.none();

const held = (state: LedgerState): ReadonlyArray<Work> =>
	Arr.filter([...state.work.values()], (work) => Draft.isLive(work) && Option.isNone(work.heldBy));

const refsOf = (works: ReadonlyArray<Work>): ReadonlyArray<WorkRef> => Arr.map(works, ({ ref }) => ref);

export const running = (state: LedgerState): ReadonlyArray<WorkRef> => refsOf(held(state));

export const waking = (state: LedgerState): ReadonlyArray<WorkRef> =>
	refsOf(Arr.filter(held(state), (work) => !Draft.isServe(work)));

export const live = (state: LedgerState): ReadonlyArray<LiveWork> =>
	Arr.map(Arr.filter([...state.work.values()], Draft.isLive), (work) => ({
		ref: work.ref,
		kind: Draft.kindOf(work),
		name: whoOf(work).name,
		terminal: Draft.terminalOf(work),
		group: work.heldBy,
	}));

const rearmed =
	(now: MonotonicNanos) =>
	(work: Work): ReadonlyArray<Command> => {
		const spent = Duration.nanos(now - work.startedAt);
		const left = (deadline: Duration.Duration) => Duration.max(Duration.zero, Duration.subtract(deadline, spent));
		const deadline = Option.filter(deadlineOf(work), () => Draft.isLive(work));

		return deadline.pipe(
			Option.map((after) => Command.ArmDeadline({ ref: work.ref, after: left(after) })),
			Option.toArray,
		);
	};

const delegatesLive = (state: LedgerState) =>
	Arr.filter(Arr.filter([...state.work.values()], Work.$is("Delegate")), Draft.isLive);

export const liveDelegates = (state: LedgerState): ReadonlyArray<StagedTarget> =>
	Arr.map(delegatesLive(state), ({ childSession: { dir, id }, ref }) => ({ dir, id, ref }));

export const nameTaken =
	(state: LedgerState) =>
	(request: StartRequest): Option.Option<NameTaken> => {
		if (!StartRequest.$is("Delegate")(request)) {
			return Option.none();
		}

		const wanted = request.brief.name;
		const holder = Arr.findFirst(delegatesLive(state), ({ brief }) => brief.name === wanted);

		return Option.map(holder, ({ ref }) => NameTaken.make({ wanted, by: ref }));
	};

export const carried = (state: LedgerState): Woke => {
	const draft = Draft.of(state);

	draft.commands.push(...Arr.flatMap([...draft.work.values()], rearmed(state.now)));

	return Draft.woke(draft);
};
