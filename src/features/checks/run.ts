import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Str from "effect/String";

import {
	entriesAt,
	fileAt,
	holdPlace,
	type Holder,
	keptBytes,
	queuesFolder,
	type Ran,
	type Receipt,
	receiptOf,
	receiptsFolder,
	recordReceipt,
	replay,
	runShown,
	said,
	shownWhenDone,
	type Wait,
	type Worktree,
	worktreeAt,
} from "#src/client/checks/index.ts";
import { type CheckInputs, checkGatesOf, checkInputsOf } from "./gates.ts";

export const checkSlotsFor = (cores: number) => Math.max(2, Math.floor(cores / 4));

interface Covered {
	readonly inputs: Option.Option<CheckInputs>;
	readonly ids: string;
}

const idsOf = (worktree: Worktree, inputs: Option.Option<CheckInputs>) =>
	Option.match(inputs, {
		onNone: () => Effect.succeedSome(worktree.tree),
		onSome: entriesAt(worktree),
	});

const packageJsonOf = (worktree: Worktree) =>
	worktree.prefix === "" ? fileAt(worktree)("package.json") : Effect.succeedNone;

const coveredOf = (worktree: Worktree, command: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const packageJson = yield* packageJsonOf(worktree);
		const inputs = Option.flatMap(packageJson, checkInputsOf(command));
		const ids = yield* idsOf(worktree, inputs);

		return Option.match(ids, {
			onNone: (): Covered => ({ inputs: Option.none(), ids: worktree.tree }),
			onSome: (listed): Covered => ({ inputs, ids: listed }),
		});
	});

const inputsText = Arr.join(", ");

const receiptKey = ({ repo, prefix }: Worktree, { ids }: Covered, command: ReadonlyArray<string>) => {
	const bytes = new TextEncoder().encode(Arr.join([ids, repo, prefix, ...command], "\0"));

	return Effect.map(
		Effect.promise(() => crypto.subtle.digest("SHA-256", bytes)),
		(digest) => Buffer.from(digest).toString("hex"),
	);
};

const holdersText = (holders: ReadonlyArray<Holder>) =>
	Arr.join(
		Arr.map(holders, ({ command, cwd, pid }) => `\`${command}\` in ${cwd} (pid ${String(pid)})`),
		"; ",
	);

const queued = ({
	what,
	folder,
	places,
	poll,
	holder,
}: {
	readonly what: string;
	readonly folder: string;
	readonly places: number;
	readonly poll: Duration.Duration;
	readonly holder: Omit<Holder, "pid">;
}) =>
	Effect.gen(function* () {
		const since = yield* Clock.currentTimeMillis;
		let waited = false;

		const onWait = ({ holders, ahead }: Wait) => {
			waited = true;

			return Console.error(`${what}: queued, ${String(ahead)} ahead of this one. Running: ${holdersText(holders)}`);
		};

		yield* holdPlace({ folder, places, poll, holder, onWait });

		if (waited) {
			const now = yield* Clock.currentTimeMillis;

			yield* Console.error(`${what}: got a place after ${String(Math.round((now - since) / 1000))} s`);
		}
	});

export interface CheckRun {
	readonly command: Arr.NonEmptyReadonlyArray<string>;
	readonly cwd: string;
	readonly home: string;
	readonly slots: number;
	readonly poll: Duration.Duration;
	readonly nice: boolean;
	readonly fresh: boolean;
}

const idOf = Str.slice(0, 12);

const shellWord = (word: string) =>
	/^[\w@%+=:,./-]+$/u.test(word) ? word : `'${Str.replaceAll("'", String.raw`'\''`)(word)}'`;

const shownOf = (command: ReadonlyArray<string>) => Arr.join(Arr.map(command, shellWord), " ");

const passedOn = ({ inputs }: Covered, { tree, root, passedAt }: Receipt) =>
	Option.match(inputs, {
		onNone: () => `on this tree, ${idOf(tree)}, in ${root} at ${passedAt}`,
		onSome: (paths) =>
			`on tree ${idOf(tree)} in ${root} at ${passedAt}, with the same ${inputsText(paths)} as this tree`,
	});

const served = (key: string, covered: Covered, receipt: Receipt) =>
	Effect.andThen(
		replay(receipt),
		said(
			`check: receipt ${idOf(key)}: \`${shownOf(receipt.command)}\` passed ${passedOn(covered, receipt)}, taking ${String(receipt.seconds)} s, so it did not run again. \`check --fresh -- ${shownOf(receipt.command)}\` runs it again.`,
		),
	);

const heldBy = Option.match({
	onNone: () => "",
	onSome: (paths: CheckInputs) => ` It holds until ${inputsText(paths)} change.`,
});

const recordPass = (
	{ home, command, cwd }: CheckRun,
	{
		key,
		worktree,
		covered,
		seconds,
		ran,
	}: {
		readonly key: string;
		readonly worktree: Worktree;
		readonly covered: Covered;
		readonly seconds: number;
		readonly ran: Ran;
	},
) =>
	Effect.gen(function* () {
		const after = yield* worktreeAt(cwd);
		const idsAfter = Option.isSome(after) ? yield* idsOf(after.value, covered.inputs) : Option.none();

		if (Option.getOrUndefined(idsAfter) !== covered.ids) {
			const changed = Option.match(covered.inputs, { onNone: () => "the tree", onSome: inputsText });

			return yield* said(`check: passed, but ${changed} changed while it ran, so it has no receipt.`);
		}

		if (Option.isNone(ran.output)) {
			return yield* said(`check: passed, but printed over ${String(keptBytes)} bytes, so it has no receipt.`);
		}

		const finished = yield* Clock.currentTimeMillis;
		const passedAt = DateTime.formatIso(DateTime.makeUnsafe(finished));

		yield* recordReceipt(receiptsFolder(home))(key, { ...worktree, ...ran.output.value, command, passedAt, seconds });

		return yield* said(
			`check: receipt ${idOf(key)}: \`${shownOf(command)}\` passed on tree ${idOf(worktree.tree)} in ${worktree.root}, taking ${String(seconds)} s.${heldBy(covered.inputs)}`,
		);
	});

const slotFor = ({ command, cwd, home, slots, poll }: CheckRun) =>
	queued({
		what: "check",
		folder: `${queuesFolder(home)}/check-slots`,
		places: slots,
		poll,
		holder: { command: shownOf(command), cwd },
	});

const timedRun = ({ command, cwd, nice }: CheckRun) =>
	Effect.timed(runShown({ command: nice ? ["nice", "-n", "10", ...command] : command, cwd }));

const runInSlot = (run: CheckRun) => Effect.scoped(Effect.andThen(slotFor(run), timedRun(run)));

const checkedOn = <Services>(
	run: CheckRun,
	worktree: Worktree,
	running: Effect.Effect<readonly [Duration.Duration, Ran], PlatformError.PlatformError, Services>,
) =>
	Effect.gen(function* () {
		const covered = yield* coveredOf(worktree, run.command);
		const key = yield* receiptKey(worktree, covered, run.command);
		const kept = run.fresh ? Option.none() : yield* receiptOf(receiptsFolder(run.home))(key);

		if (Option.isSome(kept)) {
			return yield* Effect.as(served(key, covered, kept.value), 0);
		}

		const [took, ran] = yield* running;
		const seconds = Math.round(Duration.toMillis(took) / 100) / 10;

		if (ran.exitCode === 0) {
			yield* recordPass(run, { key, worktree, covered, seconds, ran });
		}

		return ran.exitCode;
	});

const gatesChecked = (run: CheckRun, worktree: Worktree, gates: Arr.NonEmptyReadonlyArray<string>) =>
	Effect.scoped(
		Effect.gen(function* () {
			yield* slotFor(run);

			const gateChecked = (gate: string) => {
				const gateRun: CheckRun = { ...run, command: ["bun", "run", gate] };
				const header = `==> ${shownOf(gateRun.command)} <==`;

				return shownWhenDone(header)(checkedOn(gateRun, worktree, timedRun(gateRun)));
			};

			const codes = yield* Effect.forEach(gates, gateChecked, { concurrency: "unbounded" });

			return Option.getOrElse(
				Arr.findFirst(codes, (code) => code !== 0),
				() => 0,
			);
		}),
	);

const checkedAt = (run: CheckRun, worktree: Worktree) =>
	Effect.gen(function* () {
		const packageJson = yield* packageJsonOf(worktree);
		const gates = Option.flatMap(packageJson, checkGatesOf(run.command));

		return yield* Option.match(gates, {
			onNone: () => checkedOn(run, worktree, runInSlot(run)),
			onSome: (names) => gatesChecked(run, worktree, names),
		});
	});

export const runCheck = (run: CheckRun) =>
	Effect.flatMap(worktreeAt(run.cwd), (worktree) =>
		Option.match(worktree, {
			onNone: () => Effect.map(runInSlot(run), ([, { exitCode }]) => exitCode),
			onSome: (found) => checkedAt(run, found),
		}),
	);

export interface QueueRun {
	readonly name: string;
	readonly places: number;
	readonly poll: Duration.Duration;
	readonly command: Arr.NonEmptyReadonlyArray<string>;
	readonly cwd: string;
	readonly home: string;
}

export const runQueued = ({ name, places, poll, command, cwd, home }: QueueRun) => {
	const holder = { command: shownOf(command), cwd };
	const place = queued({ what: `queue ${name}`, folder: `${queuesFolder(home)}/${name}`, places, poll, holder });

	const ran = Effect.map(runShown({ command, cwd }), ({ exitCode }) => exitCode);

	return Effect.scoped(Effect.andThen(place, ran));
};
