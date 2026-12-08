import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { passthrough, stdoutOfBinary } from "#src/client/child-process/index.ts";
import { answerFileOf, PiCli, PiSessions } from "#src/client/pi/index.ts";
import {
	labelTerminal,
	type RunSpec,
	Slices,
	slicesLayer,
	TerminalAddress,
	TerminalEnd,
	terminalName,
	workLabels,
} from "#src/client/terminals/index.ts";
import {
	type Caller,
	childRoles,
	type DelegateOutcome,
	delegateStart,
	inheritedEnv,
	launch,
	modelTable,
	newAgentKey,
	Out,
	outcomeOf,
	readReply,
	rootSlices,
	runsOnAgy,
	Self,
	withAgentBin,
	workLabel,
} from "#src/features/owned-work/index.ts";
import { recordVerdict, type ReviewTarget, verdictsFolder, verdictsOf } from "#src/features/pr/index.ts";
import { asksForHelp, callOf, usage } from "./flags.ts";
import { Models } from "./models.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface Request {
	readonly argv: ReadonlyArray<string>;
	readonly env: Env;
	readonly cwd: string;
	readonly binDir: string;
	readonly pid: number;
}

export interface Report {
	readonly lines: ReadonlyArray<string>;
	readonly exitCode: 0 | 1;
}

class NotStarted extends Schema.TaggedError<NotStarted, { readonly brand: unique symbol }>()("NotStarted", {
	why: Schema.String,
	usage: Schema.Boolean,
}) {}

const notStarted = (why: string) => NotStarted.make({ why, usage: false });

const parent = Self.Root({ role: "root", level: 1 });

const delegatesFolder = (home: string) => `${home}/.local/state/pi-agent/delegates`;

const hcRun = "`hc run --bg --name <name> --`";

const setIn = (env: Env, name: string, how: string) =>
	Effect.fromNullishOr(env[name]).pipe(Effect.mapError(() => notStarted(`${name} is unset: ${how}`)));

const started = Effect.fn("started")(function* ({ argv, env, cwd }: Request) {
	const own = yield* setIn(env, "HC_TERMINAL_ID", `start ow-spawn in a terminal of its own, with ${hcRun}`);
	const terminal = TerminalAddress(own);
	const home = yield* setIn(env, "HOME", "ow-spawn keeps its delegates and verdicts below it");
	const flags = yield* Effect.mapError(callOf({ argv, cwd, parent }), (why) => NotStarted.make({ why, usage: true }));
	const held = yield* Effect.mapError(terminalName(terminal), (error) => notStarted(Out.error(error).message));

	const name = yield* Effect.fromOption(held, () =>
		notStarted(`terminal ${terminal} has no name: start it with ${hcRun}`),
	);

	const { load } = yield* Models;
	const modelRegistry = yield* Effect.mapError(load, notStarted);
	const ctx: Caller = { cwd, model: undefined, modelRegistry, sessionManager: { getBranch: () => [] } };
	const place = { cwd, dir: delegatesFolder(home) };
	const asked = { ctx, table: modelTable, roles: childRoles(parent), inherited: Option.none(), place };
	const start = yield* Effect.mapError(delegateStart(asked, { ...flags, name }), ({ why }) => notStarted(why));

	return { terminal, name, home, start };
});

type Started = Effect.Success<ReturnType<typeof started>>;

const ownTerminalEnv = (env: Env) =>
	Rec.filterMap(env, (value, key) =>
		value !== undefined && Str.startsWith("HC_TERMINAL_")(key) ? Result.succeed(value) : Result.failVoid,
	);

const hcWaitsForExit = { PI_PROGRAM_STATUS: "0" };

const promptReady = (binDir: string, { cwd, env }: RunSpec) =>
	stdoutOfBinary({ binary: `${binDir}/agy-prompt`, args: [], cwd, env, failed: (why) => why }).pipe(
		Effect.filterOrFail(
			(prompt) => Str.isNonEmpty(Str.trim(prompt)),
			() => "it printed nothing",
		),
		Effect.mapError((why) => notStarted(`agy-prompt gave the agy child no prompt: ${why}`)),
	);

const launched = Effect.fn("launched")(function* ({ env, binDir, pid }: Request, { terminal, name, start }: Started) {
	const cli = yield* PiCli;
	const path = yield* Path.Path;
	const { brief, childSession, group } = start;
	const agentKey = newAgentKey();
	const sliceOf = yield* rootSlices;
	const built = yield* Layer.build(slicesLayer({ slice: sliceOf(agentKey), rootPid: Option.some(pid) }));
	const slices = Context.get(built, Slices);

	yield* Effect.addFinalizer(() => Effect.andThen(cli.unstage(childSession), slices.stopAll));

	const inherited = inheritedEnv(withAgentBin(path.dirname(binDir))(env));
	const passEnv = { ...inherited, ...ownTerminalEnv(env), ...hcWaitsForExit };

	const child = yield* Effect.mapError(
		launch(cli)({ brief, level: parent.level + 1, childSession, passEnv }),
		({ message }) => notStarted(`cannot stage the brief: ${message}`),
	);

	const shownIn = Option.match(group, {
		onNone: () => ({}),
		onSome: (words) => ({ [workLabel.group]: words, [workLabel.groupName]: words }),
	});

	const labels = { [workLabel.kind]: "delegate", ...shownIn, ...workLabels({ agentKey, ref: name }) };
	const spec = slices.wrap({ ref: name, cwd: childSession.cwd, labels, ...child });

	yield* labelTerminal({ terminal, labels });

	if (runsOnAgy(brief.model)) {
		yield* promptReady(binDir, spec);
	}

	return spec;
});

const failedReviews = (verdicts: string, review: ReviewTarget | undefined) =>
	review === undefined
		? Effect.succeed(0)
		: Effect.map(verdictsOf(verdicts)(review), (records) => Arr.filter(records, isFail).length);

const isFail = ({ result }: { readonly result: string }) => result === "fail";

const errored = (answer: string, why: string): Report => ({
	lines: [`ow-spawn: ${why}`, `ow-spawn: errored answer=${answer}`],
	exitCode: 1,
});

const reportOf = (verdicts: string, answer: string, outcome: DelegateOutcome) =>
	Match.valueTags(outcome, {
		Failed: ({ reason }) => {
			const { reason: kind, detail } = Out.reason(reason);

			return Effect.succeed(errored(answer, `${kind}: ${detail}`));
		},
		Done: ({ verdict }) => {
			const answered = `ow-spawn: answered answer=${answer}`;

			return Option.match(verdict, {
				onNone: () => Effect.succeed<Report>({ lines: [answered], exitCode: 0 }),
				onSome: ({ record, escalation }) =>
					Effect.match(recordVerdict(verdicts)(record), {
						onFailure: ({ message }): Report => ({
							lines: [
								`ow-spawn: no verdict record at ${record.head}: ${message}`,
								`${answered} verdict=unrecorded`,
							],
							exitCode: 1,
						}),
						onSuccess: (file): Report => ({
							lines: [
								...Arr.map(Option.toArray(escalation), (next) => `ow-spawn: ${next}`),
								`${answered} verdict=${record.result} ${file}`,
							],
							exitCode: 0,
						}),
					}),
			});
		},
	});

const settled = Effect.fn("settled")(function* (
	{ home, start: { brief, childSession } }: Started,
	code: number,
	answer: string,
) {
	const sessions = yield* PiSessions;
	const verdicts = verdictsFolder(home);
	const end = TerminalEnd.Exited({ code: Option.some(code), signal: Option.none() });
	const reply = yield* readReply(sessions)({ session: childSession, model: brief.model });
	const priorFails = yield* failedReviews(verdicts, brief.review);
	const outcome = outcomeOf({ brief, childSession, end, reply, priorFails });

	return yield* reportOf(verdicts, answer, outcome);
});

const held = Effect.fn("held")(function* (request: Request) {
	if (asksForHelp(request.argv)) {
		return { lines: [usage], exitCode: 0 } satisfies Report;
	}

	const ready = yield* started(request);
	const spec = yield* launched(request, ready);
	const [binary, ...args] = spec.argv;
	const answer = answerFileOf(ready.start.childSession);
	const ran = yield* Effect.result(passthrough({ binary, args, env: spec.env, cwd: spec.cwd, detached: false }));

	return yield* Result.match(ran, {
		onFailure: ({ message }) => Effect.succeed(errored(answer, message)),
		onSuccess: (code) => settled(ready, Number(code), answer),
	});
});

export const owSpawn = (request: Request) =>
	held(request).pipe(
		Effect.scoped,
		Effect.catchTag("NotStarted", ({ why, usage: shown }) =>
			Effect.succeed<Report>({ lines: [...(shown ? [usage] : []), `ow-spawn: not started: ${why}`], exitCode: 1 }),
		),
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({ ...request.env })),
	);
