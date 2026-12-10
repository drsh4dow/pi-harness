import * as Brand from "effect/Brand";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

import type { ReviewTarget, VerdictRecord } from "#src/client/github/index.ts";
import type { ChildPi, Design, SessionAddress } from "#src/client/pi/index.ts";
import type { HcError, TerminalAddress, TerminalEnd } from "#src/client/terminals/index.ts";

export type WorkRef = string & Brand.Brand<"WorkRef">;

export const WorkRef = Brand.nominal<WorkRef>();

export type MonotonicNanos = bigint & Brand.Brand<"MonotonicNanos">;

export const MonotonicNanos = Brand.nominal<MonotonicNanos>();

export const monotonicNow = Effect.map(Clock.monotonicTimeNanos, MonotonicNanos);

export type WorkKind = "delegate" | "serve" | "watch" | "group";

export type ChildSession = SessionAddress;

interface BriefCommon extends Omit<ChildPi, "session" | "brief"> {
	readonly goal: string;
	readonly state: Option.Option<string>;
	readonly facts: Option.Option<string>;
	readonly destinationFile: Option.Option<string>;
	readonly sharedDocuments: ReadonlyArray<string>;
	readonly instructions: Option.Option<{ readonly file: string; readonly text: string }>;
}

export type Brief =
	| (BriefCommon & {
			readonly role: "owner";
			readonly ownerRules: Option.Option<string>;
			readonly design: Design;
			readonly review?: never;
			readonly allowPublish?: never;
	  })
	| (BriefCommon & {
			readonly role: "leaf";
			readonly ownerRules?: never;
			readonly review?: ReviewTarget;
			readonly allowPublish?: boolean;
	  });

export type FailReason = Data.TaggedEnum<{
	Oom: { readonly signal: number };
	Exited: { readonly code: Option.Option<number>; readonly signal: Option.Option<number> };
	Lost: { readonly why: string };
	Deadline: { readonly after: Duration.Duration };
	SpawnFailed: { readonly why: string };
	Errored: { readonly why: string };
	Cancelled: { readonly group: Option.Option<WorkRef> };
}>;

export const FailReason = Data.taggedEnum<FailReason>();

export interface Answer {
	readonly text: string;
	readonly cut: boolean;
	readonly file: string;
}

export interface Reviewed {
	readonly record: VerdictRecord;
	readonly escalation: Option.Option<string>;
}

export type Outcome = Data.TaggedEnum<{
	Done: { readonly answer: Answer; readonly verdict: Option.Option<Reviewed> };
	Fired: { readonly exitCode: number; readonly tail: string };
	Members: { readonly results: ReadonlyArray<Settled> };
	Failed: { readonly reason: FailReason };
}>;

export const Outcome = Data.taggedEnum<Outcome>();

export type DelegateOutcome = Data.TaggedEnum.Value<Outcome, "Done" | "Failed">;

export type Identity =
	| { readonly kind: "delegate"; readonly name: string; readonly session: string }
	| { readonly kind: "watch" | "serve"; readonly name: string; readonly command: string }
	| { readonly kind: "group"; readonly name: string };

export interface Settled {
	readonly ref: WorkRef;
	readonly who: Identity;
	readonly outcome: Outcome;
	readonly log: Option.Option<string>;
}

interface Settlement {
	readonly outcome: Outcome;
	readonly delivered: boolean;
}

interface Common {
	readonly ref: WorkRef;
	readonly heldBy: Option.Option<WorkRef>;
	readonly startedAt: MonotonicNanos;
	readonly settled: Option.Option<Settlement>;
}

export interface Spawn {
	readonly terminal: TerminalAddress;
	readonly learnedAt: MonotonicNanos;
}

export type Work = Data.TaggedEnum<{
	Delegate: Common & {
		readonly brief: Brief;
		readonly childSession: ChildSession;
		readonly spawn: Option.Option<Spawn>;
	};
	Watch: Common & {
		readonly name: string;
		readonly command: string;
		readonly cwd: string;
		readonly startTime: string;
		readonly deadline: Option.Option<Duration.Duration>;
		readonly log: string;
		readonly spawn: Option.Option<Spawn>;
	};
	Serve: Common & { readonly name: string; readonly command: string; readonly spawn: Option.Option<Spawn> };
	Group: Common & { readonly name: string; readonly members: ReadonlyArray<WorkRef> };
}>;

export const Work = Data.taggedEnum<Work>();

export const whoOf = (work: Work): Identity =>
	Match.valueTags(work, {
		Delegate: ({ brief, childSession }): Identity => ({
			kind: "delegate",
			name: brief.name,
			session: childSession.id,
		}),
		Watch: ({ name, command }): Identity => ({ kind: "watch", name, command }),
		Serve: ({ name, command }): Identity => ({ kind: "serve", name, command }),
		Group: ({ name }): Identity => ({ kind: "group", name }),
	});

export const logOf = (work: Work): Option.Option<string> =>
	Work.$is("Watch")(work) ? Option.as(work.spawn, work.log) : Option.none();

export type StartRequest = Data.TaggedEnum<{
	Delegate: { readonly brief: Brief; readonly childSession: ChildSession; readonly group: Option.Option<string> };
	Serve: {
		readonly name: string;
		readonly command: string;
		readonly cwd: string;
		readonly ready: Option.Option<string>;
	};
	Watch: {
		readonly name: string;
		readonly command: string;
		readonly cwd: string;
		readonly deadline: Option.Option<Duration.Duration>;
		readonly log: string;
	};
}>;

export const StartRequest = Data.taggedEnum<StartRequest>();

export type TimedRequest = StartRequest & { readonly startTime: string };

export type DelegateStart = Data.TaggedEnum.Value<StartRequest, "Delegate">;

export type WatchWork = Data.TaggedEnum.Value<Work, "Watch">;

export interface ContinueRequest {
	readonly ref: WorkRef;
	readonly message: Option.Option<string>;
	readonly group: Option.Option<string>;
}

export interface GroupRequest {
	readonly name: string;
	readonly members: ReadonlyArray<WorkRef>;
}

export class BadDelegate extends Schema.TaggedError<BadDelegate, { readonly brand: unique symbol }>()("BadDelegate", {
	why: Schema.String,
}) {}

export class NameTaken extends Schema.TaggedError<NameTaken, { readonly brand: unique symbol }>()("NameTaken", {
	wanted: Schema.String,
	by: Schema.String,
}) {}

export class NotContinuable extends Schema.TaggedError<NotContinuable, { readonly brand: unique symbol }>()(
	"NotContinuable",
	{ ref: Schema.String, why: Schema.String },
) {}

export class UnknownRef extends Schema.TaggedError<UnknownRef, { readonly brand: unique symbol }>()("UnknownRef", {
	ref: Schema.String,
}) {}

export class NotYours extends Schema.TaggedError<NotYours, { readonly brand: unique symbol }>()("NotYours", {
	ref: Schema.String,
	why: Schema.String,
}) {}

export class NoJobs extends Schema.TaggedError<NoJobs, { readonly brand: unique symbol }>()("NoJobs", {
	refs: Schema.Array(Schema.String),
}) {}

export class RepeatWait extends Schema.TaggedError<RepeatWait, { readonly brand: unique symbol }>()("RepeatWait", {
	running: Schema.Array(Schema.String),
}) {}

export type LedgerError = UnknownRef | NotYours | NoJobs | RepeatWait;

export type SpawnError = HcError | PlatformError.PlatformError;

export type StartError = SpawnError | NameTaken;

export type LedgerFailure = LedgerError | StartError | NotContinuable;

export interface Handle {
	readonly ref: WorkRef;
	readonly kind: WorkKind;
	readonly terminal: Option.Option<TerminalAddress>;
	readonly group: Option.Option<WorkRef>;
	readonly ready: Option.Option<boolean>;
}

export type LiveWork = Pick<Handle, "ref" | "kind" | "terminal" | "group"> & { readonly name: string };

export type WorkEntry = Data.TaggedEnum<{
	DelegateStarted: {
		readonly handle: WorkRef;
		readonly name: string;
		readonly model: string;
		readonly instructionsFile: Option.Option<string>;
		readonly childSessionId: string;
	};
	CommandStarted: {
		readonly handle: WorkRef;
		readonly kind: "serve" | "watch";
		readonly name: string;
		readonly command: string;
	};
	GroupStarted: {
		readonly handle: WorkRef;
		readonly name: string;
		readonly members: ReadonlyArray<WorkRef>;
	};
	JobSettled: {
		readonly handle: WorkRef;
		readonly outcome: Outcome;
		readonly log: Option.Option<string>;
		readonly end: Option.Option<TerminalEnd>;
		readonly durationMs: number;
	};
}>;

export const WorkEntry = Data.taggedEnum<WorkEntry>();
