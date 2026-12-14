import * as Arr from "effect/Array";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { ChildReply } from "#src/client/pi/index.ts";
import type { TerminalEnd } from "#src/client/terminals/index.ts";
import { Draft } from "#src/features/owned-work/step.ts";
import { type Answer, type DelegateOutcome, FailReason, Outcome } from "#src/features/owned-work/work.ts";

const answerCap = 20_000;

const paragraphBreak = "\n\n";

const blankLine = /\r?\n[^\S\n]*\n/gu;

const loneHighSurrogate = /[\uD800-\uDBFF]$/u;

const count = (characters: number) => characters.toLocaleString("en-US");

const closingLine = (kept: number, total: number, file: string) =>
	`[The answer is cut at ${count(kept)} of ${count(total)} characters. Read the whole answer in ${file}]`;

export const answerOf =
	(file: string) =>
	(text: string): Answer => {
		if (text.length <= answerCap) {
			return { text, cut: false, file };
		}

		const room = answerCap - paragraphBreak.length - closingLine(answerCap, text.length, file).length;
		const head = Str.replace(loneHighSurrogate, "")(Str.slice(0, room)(text));

		const breaks = Arr.fromIterable(Str.matchAll(blankLine)(text));
		const starts = Arr.getSomes(Arr.map(breaks, ({ index }) => Option.fromUndefinedOr(index)));

		const kept = Option.match(
			Arr.findLast(starts, (at) => at <= room),
			{
				onNone: () => head,
				onSome: (at) => Str.slice(0, at)(text),
			},
		);

		return { text: `${kept}${paragraphBreak}${closingLine(kept.length, text.length, file)}`, cut: true, file };
	};

interface Ended {
	readonly end: TerminalEnd;
	readonly reply: Option.Option<ChildReply>;
}

export const outcomeOf = ({ end, reply }: Ended): DelegateOutcome =>
	Option.match(reply, {
		onNone: () => Draft.failure(end),
		onSome: Match.valueTags({
			Answered: (answered) =>
				Draft.isCleanExit(end)
					? Outcome.Done({ answer: answerOf(answered.file)(answered.text) })
					: Draft.failure(end),
			Errored: ({ why }) =>
				Option.isSome(Draft.exitCode(end))
					? Outcome.Failed({ reason: FailReason.Errored({ why }) })
					: Draft.failure(end),
		}),
	});
