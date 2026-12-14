import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import type * as Duration from "effect/Duration";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { VerdictRecord } from "#src/client/github/index.ts";
import { type TerminalAddress, TerminalEnd } from "#src/client/terminals/index.ts";
import type { Role } from "./child.ts";
import {
	type ChildSession,
	FailReason,
	type Handle,
	type MonotonicNanos,
	Outcome,
	type Settled,
	type Spawn,
	type StartRequest,
	type WatchWork,
	Work,
	WorkEntry,
	type WorkKind,
	type WorkRef,
	logOf,
	whoOf,
} from "./work.ts";

interface TimedOutWait {
	readonly running: ReadonlyArray<WorkRef>;
}

export interface LedgerState {
	readonly role: Role;
	readonly next: number;
	readonly work: ReadonlyMap<WorkRef, Work>;
	readonly phase: "running" | "idle";
	readonly now: MonotonicNanos;
	readonly timedOutWait: Option.Option<TimedOutWait>;
}

export type Command = Data.TaggedEnum<{
	Kill: { readonly terminal: TerminalAddress };
	ShowInGroup: { readonly terminal: TerminalAddress; readonly group: WorkRef; readonly name: string };
	StopSlice: { readonly ref: WorkRef };
	ReadAnswer: {
		readonly ref: WorkRef;
		readonly session: ChildSession;
		readonly end: TerminalEnd;
	};
	ReadTail: { readonly watch: WatchWork; readonly terminal: TerminalAddress; readonly end: TerminalEnd };
	ArmDeadline: { readonly ref: WorkRef; readonly after: Duration.Duration };
	Disarm: { readonly ref: WorkRef };
	Wake: { readonly results: ReadonlyArray<Settled> };
	Append: { readonly entry: WorkEntry };
	Unstage: { readonly dir: string; readonly id: string; readonly ref: WorkRef };
	RecordVerdict: { readonly record: VerdictRecord };
}>;

export const Command = Data.taggedEnum<Command>();

export type Verdict = Data.TaggedEnum<{
	Continue: { readonly results: ReadonlyArray<Settled> };
	Idle: { readonly outstanding: ReadonlyArray<WorkRef> };
	Finish: { readonly serves: ReadonlyArray<WorkRef> };
}>;

export const Verdict = Data.taggedEnum<Verdict>();

export interface Ending {
	readonly outcome: Outcome;
	readonly end: Option.Option<TerminalEnd>;
}

export interface Step<Reply> {
	readonly state: LedgerState;
	readonly commands: ReadonlyArray<Command>;
	readonly reply: Reply;
}

export type Woke = Step<ReadonlyArray<Settled>>;

type Job = Exclude<Work, Data.TaggedEnum.Value<Work, "Serve">>;

type Group = Data.TaggedEnum.Value<Work, "Group">;

export interface Draft extends Omit<LedgerState, "work" | "next" | "phase" | "timedOutWait"> {
	readonly work: Map<WorkRef, Work>;
	readonly commands: Array<Command>;
	next: number;
	phase: LedgerState["phase"];
	timedOutWait: LedgerState["timedOutWait"];
}

const isServe = Work.$is("Serve");

const isGroup = Work.$is("Group");

const draftOf = (state: LedgerState): Draft => ({ ...state, work: new Map(state.work), commands: [] });

const kindOf = (work: Work | StartRequest): WorkKind => Str.uncapitalize(work._tag);

const spawnOf = (work: Work): Option.Option<Spawn> => (isGroup(work) ? Option.none() : work.spawn);

const terminalOf = (work: Work): Option.Option<TerminalAddress> =>
	Option.map(spawnOf(work), ({ terminal }) => terminal);

const handleOf = (work: Work): Handle => ({
	ref: work.ref,
	kind: kindOf(work),
	terminal: terminalOf(work),
	group: work.heldBy,
	ready: Option.none(),
});

const isJob = (work: Work): work is Job => !isServe(work);

const jobs = (draft: Draft): Array<Job> => Arr.filter([...draft.work.values()], isJob);

const isLive = (work: Work): boolean => Option.isNone(work.settled);

const isUnconsumed = (work: Work): boolean => Option.exists(work.settled, (settlement) => !settlement.delivered);

const find = (draft: Draft, ref: WorkRef): Option.Option<Work> => Option.fromNullishOr(draft.work.get(ref));

const findAll = (draft: Draft, refs: ReadonlyArray<WorkRef>): Array<Work> =>
	Arr.getSomes(Arr.map(refs, (ref) => find(draft, ref)));

const job = (draft: Draft, ref: WorkRef): Option.Option<Job> => Option.filter(find(draft, ref), isJob);

const isDeliverable = (candidate: Work): boolean => isUnconsumed(candidate) && Option.isNone(candidate.heldBy);

const markDelivered = (draft: Draft, taken: ReadonlyArray<Work>): void => {
	for (const work of taken) {
		draft.work.set(work.ref, {
			...work,
			settled: Option.map(work.settled, (settlement) => ({ ...settlement, delivered: true })),
		});
	}
};

const resultOf = (work: Work): Option.Option<Settled> =>
	Option.map(work.settled, ({ outcome }) => ({ ref: work.ref, who: whoOf(work), outcome, log: logOf(work) }));

const resultsOf = (taken: ReadonlyArray<Work>): Array<Settled> =>
	Arr.getSomes(Arr.map([...Arr.filter(taken, isJob), ...Arr.filter(taken, isServe)], resultOf));

const deliverable = (draft: Draft, within: (ref: WorkRef) => boolean): Array<Work> =>
	Arr.filter([...draft.work.values()], (candidate) => within(candidate.ref) && isDeliverable(candidate));

const hand = (draft: Draft, ready: ReadonlyArray<Work>): Array<Settled> => {
	markDelivered(draft, ready);

	return resultsOf(ready);
};

const takeWithJob = (draft: Draft): Array<Settled> => {
	const ready = deliverable(draft, () => true);

	return Arr.some(ready, isJob) ? hand(draft, ready) : [];
};

const wake = (draft: Draft): Array<Settled> => {
	const results = draft.phase === "idle" ? takeWithJob(draft) : [];

	if (Arr.isReadonlyArrayNonEmpty(results)) {
		draft.commands.push(Command.Wake({ results }));
		draft.phase = "running";
	}

	return results;
};

const stepOf = <Reply>({ commands, ...state }: Draft, reply: Reply): Step<Reply> => ({ state, commands, reply });

const finish = <Reply>(draft: Draft, reply: Reply): Step<Reply> => {
	wake(draft);

	return stepOf(draft, reply);
};

const woke = (draft: Draft): Woke => stepOf(draft, wake(draft));

const unstaged = (work: Work): Array<Command> =>
	Work.$is("Delegate")(work)
		? [Command.Unstage({ dir: work.childSession.dir, id: work.childSession.id, ref: work.ref })]
		: [];

const recordEnd = (draft: Draft, work: Work, { outcome, end }: Ending): void => {
	const durationMs = Number((draft.now - work.startedAt) / 1_000_000n);
	const entry = WorkEntry.JobSettled({ handle: work.ref, outcome, log: logOf(work), end, durationMs });

	if (Outcome.$is("Done")(outcome)) {
		for (const { record } of Option.toArray(outcome.verdict)) {
			draft.commands.push(Command.RecordVerdict({ record }));
		}
	}

	draft.commands.push(Command.Append({ entry }));

	if (!isGroup(work)) {
		draft.commands.push(Command.StopSlice({ ref: work.ref }), Command.Disarm({ ref: work.ref }));
	}

	draft.commands.push(...unstaged(work));
};

const holderOf = (draft: Draft, work: Work): Option.Option<Group> =>
	Option.flatMap(work.heldBy, (ref) => Option.filter(find(draft, ref), isGroup));

const groupAwaiting = (draft: Draft, work: Work): Option.Option<Group> =>
	isJob(work) ? holderOf(draft, work) : Option.none();

const settle = (draft: Draft, settling: Work, ending: Ending): void => {
	if (!isLive(settling)) {
		return;
	}

	const holder = groupAwaiting(draft, settling);

	draft.work.set(settling.ref, { ...settling, settled: Option.some({ outcome: ending.outcome, delivered: false }) });
	recordEnd(draft, settling, ending);

	if (Option.isSome(holder)) {
		settleGroup(draft, holder.value);
	}
};

const halt = (draft: Draft, ref: WorkRef, reason: FailReason): void => {
	const live = Option.filter(find(draft, ref), isLive);

	for (const terminal of live.pipe(Option.flatMap(terminalOf), Option.toArray)) {
		draft.commands.push(Command.Kill({ terminal }));
	}

	if (Option.isSome(live)) {
		settle(draft, live.value, { outcome: Outcome.Failed({ reason }), end: Option.none() });
	}
};

const settleGroup = (draft: Draft, holder: Group): void => {
	const members = findAll(draft, holder.members);

	if (Arr.some(members, (member) => isJob(member) && isLive(member))) {
		return;
	}

	for (const serve of Arr.filter(members, isServe)) {
		halt(draft, serve.ref, FailReason.Cancelled({ group: Option.some(holder.ref) }));
	}

	const taken = Arr.filter(findAll(draft, holder.members), isUnconsumed);

	settle(draft, holder, { outcome: Outcome.Members({ results: resultsOf(taken) }), end: Option.none() });
	markDelivered(draft, taken);
};

const failure = (end: TerminalEnd): Data.TaggedEnum.Value<Outcome, "Failed"> =>
	Outcome.Failed({
		reason: Match.valueTags(end, {
			Exited: ({ code, signal }) =>
				Option.isNone(code) && Option.contains(signal, 9)
					? FailReason.Oom({ signal: 9 })
					: FailReason.Exited({ code, signal }),
			Lost: ({ reason }) => FailReason.Lost({ why: reason }),
		}),
	});

const exitCode = (end: TerminalEnd): Option.Option<number> =>
	TerminalEnd.$is("Exited")(end) ? end.code : Option.none();

const isCleanExit = (end: TerminalEnd): boolean => Option.contains(exitCode(end), 0);

export const Draft = {
	of: draftOf,
	finish,
	woke,
	settle,
	settleGroup,
	holderOf,
	halt,
	find,
	findAll,
	job,
	jobs,
	takeWithJob,
	deliverable,
	hand,
	markDelivered,
	failure,
	exitCode,
	isCleanExit,
	isLive,
	unstaged,
	isServe,
	isGroup,
	kindOf,
	handleOf,
	spawnOf,
	terminalOf,
};

export type { Group, Job };
