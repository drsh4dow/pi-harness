import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { ConfirmMergeReply, ConfirmMergeTarget, ControlSocketError } from "#src/client/control-socket/index.ts";
import { Gh, type PrView } from "#src/client/github/index.ts";
import { type MergePlan, MergeRequest } from "./merge-request.ts";

export type Authorization = Data.TaggedEnum<{
	Allow: { readonly args: ReadonlyArray<string> };
	Refuse: { readonly why: string };
}>;

export const Authorization = Data.taggedEnum<Authorization>();

const readinessRefusalOf = (view: PrView, matchHeadCommit: Option.Option<string>): Option.Option<string> => {
	if (view.state !== "OPEN") {
		return Option.some(`${view.ref} is ${view.state}, not open.`);
	}

	if (view.checks === "pending" || view.checks === "fail") {
		return Option.some(`${view.ref} has checks that ${view.checks === "fail" ? "failed" : "still run"}.`);
	}

	if (Option.contains(view.reviewDecision, "CHANGES_REQUESTED")) {
		return Option.some(
			`${view.ref} has changes requested on GitHub. Address them, push, and get a new review. The gate refuses while they stand.`,
		);
	}

	if (Option.contains(view.reviewDecision, "REVIEW_REQUIRED")) {
		return Option.some(`${view.ref} still needs the approving review its branch requires.`);
	}

	if (Option.exists(matchHeadCommit, (pinned) => pinned !== view.head)) {
		return Option.some(`${view.ref} has head ${view.head}, not the --match-head-commit given.`);
	}

	return Option.none();
};

const refused = (why: string) => Authorization.Refuse({ why: `merge gate: merge refused.\n${why}` });

const canonicalDispatch = (plan: MergePlan, view: PrView) => [
	"pr",
	"merge",
	view.url,
	...plan.options,
	"--match-head-commit",
	view.head,
];

const readyView = (plan: MergePlan) =>
	Effect.gen(function* () {
		const gh = yield* Gh;
		const view = yield* gh.view(plan.selector);

		return { view, refusal: readinessRefusalOf(view, plan.matchHeadCommit) };
	});

const standalone = (plan: MergePlan) =>
	Effect.map(readyView(plan), ({ view, refusal }) =>
		Option.match(refusal, {
			onNone: () => Authorization.Allow({ args: canonicalDispatch(plan, view) }),
			onSome: refused,
		}),
	);

const changedBetween = (first: PrView, second: PrView): Option.Option<string> => {
	const changed = [
		...(first.url === second.url ? [] : [`pull request ${first.url} -> ${second.url}`]),
		...(first.base === second.base ? [] : [`base ${first.base} -> ${second.base}`]),
		...(first.head === second.head ? [] : [`head ${first.head} -> ${second.head}`]),
	];

	return Arr.isReadonlyArrayNonEmpty(changed)
		? Option.some(`The pull request changed after the human confirmed it: ${Arr.join(changed, ", ")}.`)
		: Option.none();
};

export type Confirm = (target: ConfirmMergeTarget) => Effect.Effect<ConfirmMergeReply, ControlSocketError>;

const confirmationRefusal = (confirm: Confirm, target: ConfirmMergeTarget) =>
	confirm(target).pipe(
		Effect.match({
			onFailure: ({ path, why }) =>
				Option.some(`The gate could not ask the primary at ${path} to confirm the merge: ${why}`),
			onSuccess: (reply) =>
				reply.decision === "confirmed" ? Option.none() : Option.some(`The human did not confirm it: ${reply.why}`),
		}),
	);

const primary = (confirm: Confirm, plan: MergePlan) =>
	Effect.gen(function* () {
		if (Option.isNone(plan.method)) {
			return refused(
				"Name the merge method, as in `gh pr merge <number> --squash`, so the human confirms the merge gh runs.",
			);
		}

		const first = yield* readyView(plan);

		if (Option.isSome(first.refusal)) {
			return refused(first.refusal.value);
		}

		const { repo, url, number, base, head } = first.view;
		const target = { repo, url, number, base, head, method: plan.method.value };
		const unconfirmed = yield* confirmationRefusal(confirm, target);

		if (Option.isSome(unconfirmed)) {
			return refused(unconfirmed.value);
		}

		const second = yield* readyView(plan);
		const moved = Option.orElse(second.refusal, () => changedBetween(first.view, second.view));

		return Option.match(moved, {
			onNone: () => Authorization.Allow({ args: canonicalDispatch(plan, first.view) }),
			onSome: refused,
		});
	});

export interface Gate {
	readonly actor: "standalone" | "primary";
	readonly confirm: Confirm;
}

export const gate =
	({ actor, confirm }: Gate) =>
	(request: MergeRequest): Effect.Effect<Authorization, never, Gh> =>
		MergeRequest.$match(request, {
			Refuse: ({ why }) => Effect.succeed(Authorization.Refuse({ why })),
			Merge: ({ plan }) => (actor === "primary" ? primary(confirm, plan) : standalone(plan)),
		}).pipe(
			Effect.catchTag("GhError", ({ args, why }) =>
				Effect.succeed(
					Authorization.Refuse({
						why: `merge gate: merge refused, because the gate could not read what it lands. ${Arr.join(args, " ")} failed: ${why}`,
					}),
				),
			),
		);
