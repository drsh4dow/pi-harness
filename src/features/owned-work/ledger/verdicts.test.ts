import { afterAll, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { Act, type Row, runRow } from "./ledger.fixture.ts";
import { exit, sessionRoot } from "./world.fixture.ts";

const { Hook, Start, Answer, TurnEnds, Delivered, VerdictRecords } = Act;

const verifying = (number: number, head: string) => ({ review: { repo: "o/r", number, head, patchId: "p" } });

const runs = Hook({ event: "run starts" });

const answerFile = (session: string) => `${sessionRoot}/delegates/${session}.answer.md`;

const interrogate = (pr: string, head: string) =>
	`This is review round 2 of ${pr}, and it failed. Run interrogate on head ${head} before a third review.`;

const stop =
	"This is review round 3 of o/r#4, and it failed. Stop patching: redesign the part that keeps failing, or report the work as blocked with what remains.";

const notes = "Stop here. PASS+NOTES has zero faults and does not start a repair or another review.";

const notesAgain = (pr: string) =>
	`${notes} This is review round 2 of ${pr}, and a pull request gets two repair rounds.`;

interface Woken {
	readonly ref: string;
	readonly name: string;
	readonly session: string;
	readonly text: string;
	readonly verdict: object;
}

const wake = ({ ref, name, session, text, verdict }: Woken) => ({
	ref,
	kind: "delegate",
	name,
	session,
	outcome: { status: "done", text, cut: false, answer: answerFile(session), verdict },
});

interface Recorded {
	readonly pr: number;
	readonly head: string;
	readonly result: string;
	readonly name: string;
	readonly session: string;
}

const recordOf = ({ pr, head, result, name, session }: Recorded) => ({
	repo: "o/r",
	number: pr,
	head,
	patchId: "p",
	result,
	verifier: { name, session, model: "a/b" },
	answer: answerFile(session),
});

interface Review {
	readonly repo?: string;
	readonly pr: number;
	readonly head: string;
	readonly word: "PASS" | "PASS+NOTES" | "FAIL" | "INCOMPLETE";
	readonly escalation?: string;
}

const serial = (name: string, reviews: ReadonlyArray<Review>): Row => ({
	name,
	role: "owner",
	acts: [
		runs,
		...Arr.flatMap(reviews, ({ repo = "o/r", pr, head, word }, index) => [
			Start({
				kind: "delegate",
				name: `verifier ${String(index + 1)}`,
				verifies: { review: { repo, number: pr, head, patchId: "p" } },
			}),
			Answer({ terminal: `t${String(index + 1)}`, text: `VERDICT: ${word}`, end: exit(0) }),
			TurnEnds({ expect: `continue: delegate-${String(index + 1)} done: VERDICT: ${word}` }),
		]),
		Delivered({
			expect: (sessionOf) =>
				Arr.map(reviews, ({ repo = "o/r", pr, head, word, escalation }, index) =>
					wake({
						ref: `delegate-${String(index + 1)}`,
						name: `verifier ${String(index + 1)}`,
						session: sessionOf(`t${String(index + 1)}`),
						text: `VERDICT: ${word}`,
						verdict: { pr: `${repo}#${String(pr)}`, head, result: Str.toLowerCase(word), escalation },
					}),
				),
		}),
	],
});

const rows: ReadonlyArray<Row> = [
	{
		name: "an author's verifier leaves a record with its pinned pull request and its identity, and the wake carries the verdict",
		role: "owner",
		acts: [
			runs,
			Start({ kind: "delegate", name: "verifier", verifies: verifying(1, "h1") }),
			Answer({ terminal: "t1", text: "VERDICT: FAIL\n\nFixed on a second look.\n\nVERDICT: PASS", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: VERDICT: FAIL\n\nFixed on a second look.\n\nVERDICT: PASS" }),
			Delivered({
				expect: (sessionOf) => [
					wake({
						ref: "delegate-1",
						name: "verifier",
						session: sessionOf("t1"),
						text: "VERDICT: FAIL\n\nFixed on a second look.\n\nVERDICT: PASS",
						verdict: { pr: "o/r#1", head: "h1", result: "pass" },
					}),
				],
			}),
			VerdictRecords({
				pr: 1,
				expect: (sessionOf) => [
					recordOf({ pr: 1, head: "h1", result: "pass", name: "verifier", session: sessionOf("t1") }),
				],
			}),
		],
	},
	{
		name: "a verifier's answer with no verdict line records incomplete",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "verifier", verifies: verifying(2, "h2") }),
			Answer({ terminal: "t1", text: "The tests pass.", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: The tests pass." }),
			VerdictRecords({
				pr: 2,
				expect: (sessionOf) => [
					recordOf({ pr: 2, head: "h2", result: "incomplete", name: "verifier", session: sessionOf("t1") }),
				],
			}),
		],
	},
	{
		name: "two verifiers on one head leave two records",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "verifier a", verifies: verifying(3, "h3") }),
			Start({ kind: "delegate", name: "verifier b", verifies: verifying(3, "h3") }),
			Answer({ terminal: "t1", text: "VERDICT: PASS", end: exit(0) }),
			Answer({ terminal: "t2", text: "VERDICT: PASS+NOTES", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: VERDICT: PASS; delegate-2 done: VERDICT: PASS+NOTES" }),
			VerdictRecords({
				pr: 3,
				expect: (sessionOf) => [
					recordOf({ pr: 3, head: "h3", result: "pass", name: "verifier a", session: sessionOf("t1") }),
					recordOf({ pr: 3, head: "h3", result: "pass+notes", name: "verifier b", session: sessionOf("t2") }),
				],
			}),
		],
	},
	serial(
		"three failed reviews of one pull request: the second adds the interrogate line, the third says to stop patching",
		[
			{ pr: 4, head: "h4a", word: "FAIL" },
			{ pr: 4, head: "h4b", word: "FAIL", escalation: interrogate("o/r#4", "h4b") },
			{ pr: 4, head: "h4c", word: "FAIL", escalation: stop },
		],
	),
	serial("a fail after a pass with notes is the second round", [
		{ pr: 5, head: "h5a", word: "PASS+NOTES", escalation: notes },
		{ pr: 5, head: "h5b", word: "FAIL", escalation: interrogate("o/r#5", "h5b") },
	]),
	serial("a pass with notes after a fail is the second round and names the repair-round limit", [
		{ pr: 6, head: "h6a", word: "FAIL" },
		{ pr: 6, head: "h6b", word: "PASS+NOTES", escalation: notesAgain("o/r#6") },
	]),
	serial("a second pass with notes names the repair-round limit", [
		{ pr: 7, head: "h7a", word: "PASS+NOTES", escalation: notes },
		{ pr: 7, head: "h7b", word: "PASS+NOTES", escalation: notesAgain("o/r#7") },
	]),
	serial("failed reviews at one head make one round", [
		{ pr: 8, head: "h8a", word: "FAIL" },
		{ pr: 8, head: "h8a", word: "FAIL" },
		{ pr: 8, head: "h8b", word: "FAIL", escalation: interrogate("o/r#8", "h8b") },
		{ pr: 8, head: "h8b", word: "FAIL", escalation: interrogate("o/r#8", "h8b") },
	]),
	serial("failed reviews of other repositories and pull requests do not add up", [
		{ pr: 9, head: "h9a", word: "FAIL" },
		{ repo: "o/s", pr: 9, head: "h9b", word: "FAIL" },
		{ pr: 10, head: "h10", word: "FAIL" },
		{ pr: 9, head: "h9c", word: "FAIL", escalation: interrogate("o/r#9", "h9c") },
	]),
	serial("a pass and an incomplete review add no line and no round", [
		{ pr: 11, head: "h11a", word: "FAIL" },
		{ pr: 11, head: "h11b", word: "PASS" },
		{ pr: 11, head: "h11c", word: "INCOMPLETE" },
		{ pr: 11, head: "h11d", word: "FAIL", escalation: interrogate("o/r#11", "h11d") },
	]),
];

test.each(rows)("$name", (row) => Effect.runPromise(runRow(row)));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${sessionRoot}`.quiet())));
