import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { Destination, type PushPlan } from "./plan.ts";

export interface Repository {
	readonly urls: ReadonlyArray<string>;
	readonly current: Option.Option<string>;
	readonly upstream: Option.Option<string>;
	readonly configured: ReadonlyArray<Destination>;
	readonly pushDefault: Option.Option<string>;
}

const sharedBranches = ["main", "master", "staging", "prod", "production"];

const isShared = (name: string) => sharedBranches.includes(name);

const isLocal = (url: string) => {
	if (Str.startsWith("file://")(url)) {
		return true;
	}

	if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(url)) {
		return false;
	}

	const colon = Str.indexOf(":")(url);
	const slash = Str.indexOf("/")(url);

	return Option.match(colon, {
		onNone: () => true,
		onSome: (at) => Option.exists(slash, (before) => before < at),
	});
};

export const pushesToLocalPath = ({ urls }: Repository) =>
	Arr.isReadonlyArrayNonEmpty(urls) && Arr.every(urls, isLocal);

const escaped = Str.replaceAll(/[.+?^${}()|[\]\\]/gu, String.raw`\$&`);

const globMatches = (glob: string) => {
	const parts = Arr.map(Str.split(glob, "*"), escaped);
	const pattern = new RegExp(`^${Arr.join(parts, ".*")}$`, "u");

	return (name: string) => pattern.test(name);
};

const refusedPush = (branch: string) =>
	Arr.join(
		[
			`push guard: refused a push to ${branch}, a shared branch.`,
			`Shared branches change only through a PR. Push a work branch and open a PR against ${branch}.`,
		],
		"\n",
	);

const sweepingPush = (what: string) =>
	Arr.join(
		[
			`push guard: refused ${what}, which pushes the shared branches too.`,
			"Shared branches change only through a PR. Push your work branch by name and open a PR.",
		],
		"\n",
	);

const destinationsOf = (plan: PushPlan, repository: Repository): ReadonlyArray<Destination> => {
	if (Arr.isReadonlyArrayNonEmpty(plan.destinations) || plan.tags) {
		return plan.destinations;
	}

	if (Arr.isReadonlyArrayNonEmpty(repository.configured)) {
		return repository.configured;
	}

	return Option.contains(repository.pushDefault, "matching")
		? [Destination.Matching({ refspec: ":" })]
		: [Destination.Current({ source: "HEAD" })];
};

const refusalAt = ({ current, upstream }: Repository) =>
	Destination.$match({
		Branch: ({ name }) => Option.map(Option.liftPredicate(name, isShared), refusedPush),
		Pattern: ({ glob }) => Option.map(Arr.findFirst(sharedBranches, globMatches(glob)), refusedPush),
		Current: () => {
			const upstreamBranch = Option.map(upstream, Str.replace(/^refs\/heads\//u, ""));

			return Option.map(
				Arr.findFirst([...Option.toArray(current), ...Option.toArray(upstreamBranch)], isShared),
				refusedPush,
			);
		},
		Matching: () => Option.some(sweepingPush("a matching push")),
		Other: () => Option.none(),
	});

export const refusalOf = ({
	plan,
	repository,
}: {
	readonly plan: PushPlan;
	readonly repository: Repository;
}): Option.Option<string> => {
	if (pushesToLocalPath(repository)) {
		return Option.none();
	}

	if (plan.mirror) {
		return Option.some(sweepingPush("--mirror"));
	}

	if (plan.all) {
		return Option.some(sweepingPush("--all"));
	}

	return Arr.findFirst(destinationsOf(plan, repository), refusalAt(repository));
};
