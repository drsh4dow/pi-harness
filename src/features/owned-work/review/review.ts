import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import { Type } from "typebox";

import type { Gh } from "#src/client/github/index.ts";
import type { ChildReply } from "#src/client/pi/index.ts";
import type { TerminalEnd } from "#src/client/terminals/index.ts";
import type { Brief, ChildSession } from "#src/features/owned-work/child.ts";
import { modelKeyOf } from "#src/features/owned-work/models.ts";
import { Draft, type LedgerState } from "#src/features/owned-work/step.ts";
import {
	type Answer,
	BadDelegate,
	type DelegateOutcome,
	FailReason,
	Outcome,
	type Reviewed,
	type Work,
} from "#src/features/owned-work/work.ts";
import { pin, type ReviewTarget, VerdictResult } from "#src/features/pr/index.ts";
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

const escalationOf = (fails: number, { repo, number, head }: ReviewTarget): Option.Option<string> => {
	const pr = `${repo}#${String(number)}`;

	if (fails === 2) {
		return Option.some(
			`This is the second failed review of ${pr}. Run interrogate on head ${head} before a third serial review.`,
		);
	}

	return fails > 2
		? Option.some(
				`This is failed review ${String(fails)} of ${pr}. Stop patching: redesign the part that keeps failing, or report the work as blocked with what remains.`,
			)
		: Option.none();
};

const isFailOn =
	({ repo, number }: ReviewTarget) =>
	(work: Work): boolean =>
		Option.exists(work.settled, ({ outcome }) =>
			Outcome.$is("Done")(outcome)
				? Option.exists(
						outcome.verdict,
						({ record }) => record.repo === repo && record.number === number && record.result === "fail",
					)
				: false,
		);

export const failedReviews =
	(state: LedgerState) =>
	({ review }: Brief): number =>
		review === undefined ? 0 : Arr.filter([...state.work.values()], isFailOn(review)).length;

interface Ended {
	readonly brief: Brief;
	readonly childSession: ChildSession;
	readonly end: TerminalEnd;
	readonly reply: Option.Option<ChildReply>;
	readonly priorFails: number;
}

const reviewedOf = (
	{ brief, childSession, priorFails }: Ended,
	{ text, file }: Pick<Answer, "text" | "file">,
): Option.Option<Reviewed> =>
	Option.map(Option.fromUndefinedOr(brief.review), (target) => {
		const result = Option.getOrElse(lastLineVerdict(text), (): VerdictResult => "incomplete");
		const verifier = { name: brief.name, session: childSession.id, model: modelKeyOf(brief.model) };
		const fails = result === "fail" ? priorFails + 1 : 0;

		return { record: { ...target, result, verifier, answer: file }, escalation: escalationOf(fails, target) };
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
