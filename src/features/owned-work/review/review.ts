import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import { Type } from "typebox";

import { type Gh, type ReviewTarget, VerdictResult, pin } from "#src/client/github/index.ts";
import type { ChildReply } from "#src/client/pi/index.ts";
import type { TerminalEnd } from "#src/client/terminals/index.ts";
import { aliases, modelKeyOf } from "#src/features/owned-work/models.ts";
import { Draft, type LedgerState } from "#src/features/owned-work/step.ts";
import {
	type Answer,
	BadDelegate,
	type Brief,
	type ChildSession,
	type DelegateOutcome,
	FailReason,
	Outcome,
	type Reviewed,
	type Work,
} from "#src/features/owned-work/work.ts";
import { answerOf } from "./answer.ts";

export const reviewsParam = Type.String({
	pattern: String.raw`\S`,
	description:
		"Leaves only: the pull request, as a number or URL, that this leaf verifies at its current head; your ledger records the `VERDICT:` line its answer ends with.",
});

export const withReview =
	(reviews: string | undefined) =>
	(brief: Brief): Effect.Effect<Brief, BadDelegate, Gh> => {
		if (reviews === undefined) {
			return Effect.succeed(brief);
		}

		if (brief.role === "owner") {
			return Effect.fail(
				BadDelegate.make({ why: "`reviews` starts a verifier, which is a leaf: name role `leaf`" }),
			);
		}

		const { id } = aliases.architect;

		if (brief.model.id === id || Str.endsWith(`/${id}`)(brief.model.id)) {
			return Effect.fail(
				BadDelegate.make({
					why: `\`reviews\` starts a verifier, and ${modelKeyOf(brief.model)} runs ${id}, which never reviews: name \`lead\` or \`code\``,
				}),
			);
		}

		return Effect.mapBoth(pin(reviews), {
			onSuccess: (review) => ({ ...brief, review }),
			onFailure: ({ why }) => BadDelegate.make({ why: `cannot pin pull request ${reviews}: ${why}` }),
		});
	};

const verdictPattern = /^[\s*_`]*VERDICT:\s*(?<word>PASS\+NOTES|PASS|FAIL|INCOMPLETE)[\s*_`.]*$/iu;

const decodeResult = Schema.decodeUnknownOption(VerdictResult);

export const lastLineVerdict = (text: string): Option.Option<VerdictResult> => {
	const last = Arr.findLast(Str.split(text, "\n"), (line) => Str.isNonEmpty(Str.trim(line)));
	const word = Option.flatMap(last, (line) => Option.fromNullishOr(verdictPattern.exec(line)?.groups?.["word"]));

	return Option.flatMap(word, (found) => decodeResult(Str.toLowerCase(found)));
};

const passNotesStop = "Stop here. PASS+NOTES has zero faults and does not start a repair or another review.";

const escalationOf = (
	result: VerdictResult,
	rounds: number,
	{ repo, number, head }: ReviewTarget,
): Option.Option<string> => {
	const round = `This is review round ${String(rounds)} of ${repo}#${String(number)}`;

	if (result === "pass+notes") {
		return Option.some(
			rounds === 1 ? passNotesStop : `${passNotesStop} ${round}, and a pull request gets two repair rounds.`,
		);
	}

	if (result !== "fail" || rounds === 1) {
		return Option.none();
	}

	return Option.some(
		rounds === 2
			? `${round}, and it failed. Run interrogate on head ${head} before a third review.`
			: `${round}, and it failed. Stop patching: redesign the part that keeps failing, or report the work as blocked with what remains.`,
	);
};

const verdictOf = (work: Work): Option.Option<Reviewed> =>
	Option.flatMap(work.settled, ({ outcome }) => (Outcome.$is("Done")(outcome) ? outcome.verdict : Option.none()));

const isRoundOf =
	({ repo, number, head }: ReviewTarget) =>
	({ record }: Reviewed): boolean =>
		record.repo === repo &&
		record.number === number &&
		record.head !== head &&
		(record.result === "fail" || record.result === "pass+notes");

export const priorReviewRounds =
	(state: LedgerState) =>
	({ review }: Brief): number => {
		if (review === undefined) {
			return 0;
		}

		const verdicts = Arr.getSomes(Arr.map([...state.work.values()], verdictOf));
		const rounds = Arr.filter(verdicts, isRoundOf(review));

		return Arr.dedupe(Arr.map(rounds, ({ record }) => record.head)).length;
	};

interface Ended {
	readonly brief: Brief;
	readonly childSession: ChildSession;
	readonly end: TerminalEnd;
	readonly reply: Option.Option<ChildReply>;
	readonly priorRounds: number;
}

const reviewedOf = (
	{ brief, childSession, priorRounds }: Ended,
	{ text, file }: Pick<Answer, "text" | "file">,
): Option.Option<Reviewed> =>
	Option.map(Option.fromUndefinedOr(brief.review), (target) => {
		const result = Option.getOrElse(lastLineVerdict(text), (): VerdictResult => "incomplete");
		const verifier = { name: brief.name, session: childSession.id, model: modelKeyOf(brief.model) };

		return {
			record: { ...target, result, verifier, answer: file },
			escalation: escalationOf(result, priorRounds + 1, target),
		};
	});

export const outcomeOf = (ended: Ended): DelegateOutcome => {
	const { end, reply } = ended;

	return Option.match(reply, {
		onNone: () => Draft.failure(end),
		onSome: Match.valueTags({
			Answered: (answered) =>
				Draft.isCleanExit(end)
					? Outcome.Done({
							answer: answerOf(answered.file)(answered.text),
							verdict: reviewedOf(ended, answered),
						})
					: Draft.failure(end),
			Errored: ({ why }) =>
				Option.isSome(Draft.exitCode(end))
					? Outcome.Failed({ reason: FailReason.Errored({ why }) })
					: Draft.failure(end),
		}),
	});
};
