import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Str from "effect/String";

export type MergeRequest = Data.TaggedEnum<{
	Merge: { readonly pr: string };
	Refuse: { readonly why: string };
}>;

export const MergeRequest = Data.taggedEnum<MergeRequest>();

const valueFlags = new Set([
	"-R",
	"--repo",
	"-b",
	"--body",
	"-F",
	"--body-file",
	"-t",
	"--subject",
	"-A",
	"--author-email",
	"--match-head-commit",
	"--merge-method",
	"-B",
	"--base",
	"-H",
	"--head",
	"--title",
]);

type Flag = readonly [name: string, value: string];

interface Parsed {
	readonly positionals: ReadonlyArray<string>;
	readonly flags: ReadonlyArray<Flag>;
}

const flagOf = (token: string, rest: ReadonlyArray<string>): readonly [Flag, ReadonlyArray<string>] => {
	const equals = Str.indexOf("=")(token);

	if (Str.startsWith("--")(token) && Option.isSome(equals)) {
		return [[Str.slice(0, equals.value)(token), Str.slice(equals.value + 1)(token)], rest];
	}

	const short = Str.slice(0, 2)(token);

	if (!Str.startsWith("--")(token) && token.length > 2 && valueFlags.has(short)) {
		return [[short, Str.replace(/^=/u, "")(Str.slice(2)(token))], rest];
	}

	return valueFlags.has(token) ? [[token, rest[0] ?? ""], Arr.drop(rest, 1)] : [[token, "true"], rest];
};

const parsed = (argv: ReadonlyArray<string>): Parsed => {
	const [token, ...rest] = argv;

	if (token === undefined) {
		return { positionals: [], flags: [] };
	}

	if (!Str.startsWith("-")(token)) {
		const after = parsed(rest);

		return { ...after, positionals: [token, ...after.positionals] };
	}

	const [flag, left] = flagOf(token, rest);
	const after = parsed(left);

	return { ...after, flags: [flag, ...after.flags] };
};

type Values = (...names: ReadonlyArray<string>) => ReadonlyArray<string>;

const falseValues = new Set(["false", "0", "f", "F", "FALSE", "False"]);

const isOn = (values: ReadonlyArray<string>) => Option.exists(Arr.last(values), (value) => !falseValues.has(value));

const refuse = (lines: ReadonlyArray<string>) => MergeRequest.Refuse({ why: Arr.join(lines, "\n") });

const deferred = (pr: string) =>
	refuse([
		"merge gate: a deferred merge is refused.",
		"GitHub would merge later, at whatever head is ready then, without this check.",
		`Wait for the checks with \`gh pr checks ${pr} --watch\`, then run \`gh pr merge ${pr} --squash\`.`,
		"The gate pins that merge to the head it checked.",
	]);

const prUrl = (repo: string, number: string) =>
	Str.split(repo, "/").length === 3 ? `https://${repo}/pull/${number}` : `https://github.com/${repo}/pull/${number}`;

const selectorOf = (target: string, repo: Option.Option<string>): Option.Option<string> => {
	if (/^\d+$/u.test(target)) {
		return repo.pipe(Option.match({ onNone: () => target, onSome: (named) => prUrl(named, target) }), Option.some);
	}

	return Option.isSome(repo) && !Str.startsWith("https://")(target) ? Option.none() : Option.some(target);
};

const prMergeOf = (target: string | undefined, values: Values): Option.Option<MergeRequest> => {
	if (isOn(values("--disable-auto"))) {
		return Option.none();
	}

	const repo = Arr.last(values("-R", "--repo"));

	if (isOn(values("--auto"))) {
		const named = Option.match(repo, { onNone: () => "", onSome: (name) => ` -R ${name}` });

		return Option.some(deferred(`${target ?? "<number>"}${named}`));
	}

	if (target === undefined) {
		return Option.some(
			refuse([
				"merge gate: name the pull request, as in `gh pr merge <number> --squash`.",
				"The gate checks the verdicts of the pull request you name.",
			]),
		);
	}

	const selector = selectorOf(target, repo);

	return selector.pipe(
		Option.match({
			onNone: () =>
				refuse([
					"merge gate: with -R, name the pull request by number or URL, as in `gh pr merge <number> -R <owner/repo> --squash`.",
					"The gate would read a branch name in this folder's repository, not the one -R names.",
				]),
			onSome: (pr) => MergeRequest.Merge({ pr }),
		}),
		Option.some,
	);
};

const restMerge = /pulls\/[^/]+\/merge/u;

const apiMergeOf = (argv: ReadonlyArray<string>): Option.Option<MergeRequest> => {
	if (Arr.some(argv, Str.includes("enablePullRequestAutoMerge"))) {
		return Option.some(deferred("<number>"));
	}

	return Arr.some(argv, (arg) => restMerge.test(arg) || Str.includes("mergePullRequest")(arg))
		? Option.some(
				refuse([
					"merge gate: the gate does not merge through `gh api`.",
					"Run `gh pr merge <number> --squash` instead. The gate pins it to the head it checked.",
					"Read whether it merged with `gh pr view <number> --json state,mergedAt`.",
				]),
			)
		: Option.none();
};

const publishingStackCommands: ReadonlySet<string | undefined> = new Set(["push", "submit", "sync", "merge"]);

export const publishesPr = (argv: ReadonlyArray<string>) => {
	const [command, sub] = parsed(argv).positionals;

	if (command === "pr") {
		return sub === "create" || sub === "merge";
	}

	if (command === "stack") {
		return publishingStackCommands.has(sub);
	}

	return command === "api" && Option.isSome(apiMergeOf(argv));
};

export const mergeRequestOf = (argv: ReadonlyArray<string>): Option.Option<MergeRequest> => {
	const { positionals, flags } = parsed(argv);
	const [command, sub = "", target] = positionals;
	const values: Values = (...names) => Arr.flatMap(flags, ([name, value]) => (names.includes(name) ? [value] : []));

	if (sub === "merge" && command === "pr") {
		return prMergeOf(target, values);
	}

	if (sub === "merge" && command === "stack") {
		return Option.some(
			refuse([
				"merge gate: `gh stack merge` is refused because it cannot pin each pull request to a verified head.",
				"Merge one pull request at a time with `gh pr merge <number> --squash`.",
			]),
		);
	}

	return command === "api" ? apiMergeOf(argv) : Option.none();
};
