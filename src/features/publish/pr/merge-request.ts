import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Str from "effect/String";

import type { MergeMethod } from "#src/client/control-socket/index.ts";

export interface MergePlan {
	readonly selector: string;
	readonly method: Option.Option<MergeMethod>;
	readonly matchHeadCommit: Option.Option<string>;
	readonly options: ReadonlyArray<string>;
}

export type MergeRequest = Data.TaggedEnum<{
	Merge: { readonly plan: MergePlan };
	Refuse: { readonly why: string };
}>;

export const MergeRequest = Data.taggedEnum<MergeRequest>();

const prMergeValueFlags: ReadonlyMap<string, string> = new Map([
	["-R", "--repo"],
	["--repo", "--repo"],
	["-b", "--body"],
	["--body", "--body"],
	["-F", "--body-file"],
	["--body-file", "--body-file"],
	["-t", "--subject"],
	["--subject", "--subject"],
	["-A", "--author-email"],
	["--author-email", "--author-email"],
	["--match-head-commit", "--match-head-commit"],
]);

const prMergeBooleanFlags: ReadonlyMap<string, string> = new Map([
	["--admin", "--admin"],
	["--auto", "--auto"],
	["--disable-auto", "--disable-auto"],
	["-m", "--merge"],
	["--merge", "--merge"],
	["-s", "--squash"],
	["--squash", "--squash"],
	["-r", "--rebase"],
	["--rebase", "--rebase"],
	["-d", "--delete-branch"],
	["--delete-branch", "--delete-branch"],
]);

const stackValueFlags: ReadonlySet<string> = new Set([
	"-R",
	"--repo",
	"--remote",
	"--base",
	"-b",
	"--branch",
	"-m",
	"--message",
	"--attach",
	"--merge-method",
]);

const apiValueFlags: ReadonlySet<string> = new Set([
	"-X",
	"--method",
	"-f",
	"--raw-field",
	"-F",
	"--field",
	"-H",
	"--header",
	"--input",
	"-q",
	"--jq",
	"--hostname",
	"-t",
	"--template",
	"--cache",
	"-p",
	"--preview",
]);

type Flag = readonly [name: string, value: string];

interface Parsed {
	readonly positionals: ReadonlyArray<string>;
	readonly flags: ReadonlyArray<Flag>;
}

const flagOf = (
	token: string,
	rest: ReadonlyArray<string>,
	valueFlags: ReadonlySet<string>,
): readonly [Flag, ReadonlyArray<string>] => {
	if (Str.startsWith("--")(token)) {
		const equals = Str.indexOf("=")(token);

		if (Option.isSome(equals)) {
			return [[Str.slice(0, equals.value)(token), Str.slice(equals.value + 1)(token)], rest];
		}

		return valueFlags.has(token) ? [[token, rest[0] ?? ""], Arr.drop(rest, 1)] : [[token, "true"], rest];
	}

	const short = Str.slice(0, 2)(token);
	const attached = Str.slice(2)(token);

	if (Str.startsWith("=")(attached)) {
		return [[short, Str.slice(1)(attached)], rest];
	}

	if (valueFlags.has(short)) {
		return attached === "" ? [[short, rest[0] ?? ""], Arr.drop(rest, 1)] : [[short, attached], rest];
	}

	return [[short, "true"], attached === "" ? rest : [`-${attached}`, ...rest]];
};

const parsed = (argv: ReadonlyArray<string>, valueFlags: ReadonlySet<string>): Parsed => {
	const [token, ...rest] = argv;

	if (token === undefined) {
		return { positionals: [], flags: [] };
	}

	if (!Str.startsWith("-")(token)) {
		const after = parsed(rest, valueFlags);

		return { ...after, positionals: [token, ...after.positionals] };
	}

	const [flag, left] = flagOf(token, rest, valueFlags);
	const after = parsed(left, valueFlags);

	return { ...after, flags: [flag, ...after.flags] };
};

const cobraWords = (argv: ReadonlyArray<string>): ReadonlyArray<string> => {
	const [token, ...rest] = argv;

	if (token === undefined || token === "--") {
		return [];
	}

	if (!Str.startsWith("-")(token)) {
		return [token, ...cobraWords(rest)];
	}

	const takesNext = !Str.includes("=")(token) && (Str.startsWith("--")(token) || token.length === 2);

	return cobraWords(takesNext ? Arr.drop(rest, 1) : rest);
};

const unwrapped = (words: ReadonlyArray<string>) =>
	(words[0] === "extension" || words[0] === "ext") && words[1] === "exec" ? Arr.drop(words, 2) : words;

const wordsOf = (argv: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<string>> => {
	const cobra = unwrapped(cobraWords(argv));

	return cobra[0] === "stack" ? [cobra, unwrapped(parsed(argv, stackValueFlags).positionals)] : [cobra];
};

const withoutFirst = (words: ReadonlyArray<string>, word: string) =>
	Option.match(
		Arr.findFirstIndex(words, (each) => each === word),
		{ onNone: () => words, onSome: (at) => Arr.remove(words, at) },
	);

type Values = (...names: ReadonlyArray<string>) => ReadonlyArray<string>;

const valuesOf =
	(flags: ReadonlyArray<Flag>): Values =>
	(...names) =>
		Arr.flatMap(flags, ([name, value]) => (names.includes(name) ? [value] : []));

const trueValues = new Set(["true", "1", "t", "T", "TRUE", "True"]);

const falseValues = new Set(["false", "0", "f", "F", "FALSE", "False"]);

const refuse = (lines: ReadonlyArray<string>) => MergeRequest.Refuse({ why: Arr.join(lines, "\n") });

type Read = Result.Result<readonly [ReadonlyArray<Flag>, ReadonlyArray<string>], string>;

const booleanOf = (name: string, attached: Option.Option<string>): Result.Result<string, string> => {
	if (Option.isNone(attached) || trueValues.has(attached.value)) {
		return Result.succeed("true");
	}

	return falseValues.has(attached.value)
		? Result.succeed("false")
		: Result.fail(`${name}=${attached.value} is not true or false`);
};

const prMergeFlagOf = (name: string, attached: Option.Option<string>, rest: ReadonlyArray<string>): Read => {
	const valueFlag = prMergeValueFlags.get(name);

	if (valueFlag !== undefined) {
		if (Option.isSome(attached)) {
			return Result.succeed([[[valueFlag, attached.value]], rest]);
		}

		const [value, ...left] = rest;

		return value === undefined ? Result.fail(`${name} needs a value`) : Result.succeed([[[valueFlag, value]], left]);
	}

	const booleanFlag = prMergeBooleanFlags.get(name);

	if (booleanFlag === undefined) {
		return Result.fail(`${name} is not a flag of gh pr merge that the gate reads`);
	}

	return Result.map(booleanOf(name, attached), (value) => [[[booleanFlag, value]], rest]);
};

const shortFlagsOf = (token: string, rest: ReadonlyArray<string>): Read => {
	const name = Str.slice(0, 2)(token);
	const after = Str.slice(2)(token);

	if (after === "") {
		return prMergeFlagOf(name, Option.none(), rest);
	}

	if (Str.startsWith("=")(after) || prMergeValueFlags.has(name)) {
		return prMergeFlagOf(name, Option.some(Str.startsWith("=")(after) ? Str.slice(1)(after) : after), rest);
	}

	return Result.gen(function* () {
		const [flags] = yield* prMergeFlagOf(name, Option.none(), []);
		const [more, left] = yield* shortFlagsOf(`-${after}`, rest);

		return [[...flags, ...more], left] as const;
	});
};

const longFlagOf = (token: string, rest: ReadonlyArray<string>): Read =>
	Option.match(Str.indexOf("=")(token), {
		onNone: () => prMergeFlagOf(token, Option.none(), rest),
		onSome: (at) => prMergeFlagOf(Str.slice(0, at)(token), Option.some(Str.slice(at + 1)(token)), rest),
	});

const prMergeArgsOf = (argv: ReadonlyArray<string>): Result.Result<Parsed, string> => {
	const [token, ...rest] = argv;

	if (token === undefined) {
		return Result.succeed({ positionals: [], flags: [] });
	}

	if (token === "--") {
		return Result.succeed({ positionals: rest, flags: [] });
	}

	if (!Str.startsWith("-")(token) || token === "-") {
		return Result.map(prMergeArgsOf(rest), (after) => ({ ...after, positionals: [token, ...after.positionals] }));
	}

	return Result.gen(function* () {
		const [flags, left] = yield* Str.startsWith("--")(token) ? longFlagOf(token, rest) : shortFlagsOf(token, rest);
		const after = yield* prMergeArgsOf(left);

		return { ...after, flags: [...flags, ...after.flags] };
	});
};

const isOn = (values: ReadonlyArray<string>) => Option.contains(Arr.last(values), "true");

const deferred = (pr: string) =>
	refuse([
		"merge gate: a deferred merge is refused.",
		"GitHub would merge later, at whatever head is ready then, without this check.",
		`Wait for the checks with \`gh pr checks ${pr} --watch\`, then run \`gh pr merge ${pr} --squash\`.`,
		"The gate pins that merge to the head it checked.",
	]);

const admin = refuse([
	"merge gate: an --admin merge is refused.",
	"It merges past the branch protections and the checks that make a pull request ready.",
	"Wait until the pull request is ready, then run `gh pr merge <number> --squash` without --admin.",
]);

const repoName = /^[^\s/]+\/[^\s/]+(?:\/[^\s/]+)?$/u;

const prUrlParts = /^https:\/\/(?<host>[^/]+)\/(?<repo>[^/]+\/[^/]+)\/pull\/\d+$/u;

const hostedRepo = (repo: string) => (Str.split(repo, "/").length === 3 ? repo : `github.com/${repo}`);

const prUrl = (repo: string, number: string) => `https://${hostedRepo(repo)}/pull/${number}`;

const urlRepo = (url: string) => Str.replace(prUrlParts, "$<host>/$<repo>")(url);

const withRepo = (target: string, repo: string): Result.Result<string, ReadonlyArray<string>> => {
	if (/^\d+$/u.test(target)) {
		return Result.succeed(prUrl(repo, target));
	}

	if (!prUrlParts.test(target)) {
		return Result.fail([
			"merge gate: with -R, name the pull request by number or URL, as in `gh pr merge <number> -R <owner/repo> --squash`.",
			"The gate would read a branch name in this folder's repository, not the one -R names.",
		]);
	}

	return Str.toLowerCase(urlRepo(target)) === Str.toLowerCase(hostedRepo(repo))
		? Result.succeed(target)
		: Result.fail([
				`merge gate: -R ${repo} names another repository than ${target}.`,
				"Name the pull request once, by its URL or by its number with -R.",
			]);
};

const selectorOf = (target: string, repo: Option.Option<string>): Result.Result<string, ReadonlyArray<string>> =>
	Option.match(repo, {
		onNone: () => Result.succeed(target),
		onSome: (named) =>
			repoName.test(named)
				? withRepo(target, named)
				: Result.fail([`merge gate: -R ${named} is not a repository, as in -R owner/repo or -R host/owner/repo.`]),
	});

const methods: ReadonlyArray<MergeMethod> = ["merge", "squash", "rebase"];

const prMergeFlagNames = [...new Set([...prMergeValueFlags.values(), ...prMergeBooleanFlags.values()])];

const lastAs = (values: Values, name: string) =>
	Option.match(Arr.last(values(name)), { onNone: () => [], onSome: (value) => [name, value] });

const deleteBranchOption = (values: Values) =>
	Option.match(Arr.last(values("--delete-branch")), {
		onNone: () => [],
		onSome: (value) => (value === "true" ? ["--delete-branch"] : ["--delete-branch=false"]),
	});

const planOf = (positionals: ReadonlyArray<string>, values: Values): Result.Result<MergePlan, ReadonlyArray<string>> =>
	Result.gen(function* () {
		const ambiguous = Arr.findFirst(prMergeFlagNames, (name) => new Set(values(name)).size > 1);

		if (Option.isSome(ambiguous)) {
			return yield* Result.fail([
				`merge gate: ${ambiguous.value} is given more than once with different values.`,
				"Give it once, so the gate checks the merge gh runs.",
			]);
		}

		const [target, ...others] = positionals;

		if (target === undefined) {
			return yield* Result.fail([
				"merge gate: name the pull request, as in `gh pr merge <number> --squash`.",
				"The gate checks the pull request you name.",
			]);
		}

		if (Str.startsWith("-")(target)) {
			return yield* Result.fail([`merge gate: name the pull request by its number, URL or branch, not ${target}.`]);
		}

		if (Arr.isReadonlyArrayNonEmpty(others)) {
			return yield* Result.fail([
				`merge gate: name only one pull request, not ${Arr.join(positionals, " ")}.`,
				"Merge one pull request at a time with `gh pr merge <number> --squash`.",
			]);
		}

		const selector = yield* selectorOf(target, Arr.last(values("--repo")));
		const chosen = Arr.filter(methods, (method) => isOn(values(`--${method}`)));

		if (chosen.length > 1) {
			return yield* Result.fail([
				`merge gate: name one merge method, not ${Arr.join(
					Arr.map(chosen, (method) => `--${method}`),
					" and ",
				)}.`,
			]);
		}

		const matchHeadCommit = Arr.last(values("--match-head-commit"));

		if (Option.exists(matchHeadCommit, (head) => !/\S/u.test(head))) {
			return yield* Result.fail(["merge gate: --match-head-commit needs a commit."]);
		}

		const options = [
			...lastAs(values, "--repo"),
			...Arr.map(chosen, (method) => `--${method}`),
			...deleteBranchOption(values),
			...lastAs(values, "--subject"),
			...lastAs(values, "--body"),
			...lastAs(values, "--body-file"),
			...lastAs(values, "--author-email"),
		];

		return { selector, method: Arr.head(chosen), matchHeadCommit, options };
	});

const prMergeOf = ({ positionals, flags }: Parsed): Option.Option<MergeRequest> => {
	const values = valuesOf(flags);

	if (isOn(values("--admin"))) {
		return Option.some(admin);
	}

	if (isOn(values("--auto"))) {
		const named = Option.match(Arr.last(values("--repo")), { onNone: () => "", onSome: (name) => ` -R ${name}` });

		return Option.some(deferred(`${positionals[0] ?? "<number>"}${named}`));
	}

	if (isOn(values("--disable-auto"))) {
		const methodNamed = Arr.some(methods, (method) => isOn(values(`--${method}`)));

		return methodNamed
			? Option.some(
					refuse([
						"merge gate: --disable-auto with a merge method is refused.",
						"Turn off auto-merge with `gh pr merge <number> --disable-auto` alone, then merge with `gh pr merge <number> --squash`.",
					]),
				)
			: Option.none();
	}

	return planOf(positionals, values).pipe(
		Result.match({ onFailure: refuse, onSuccess: (plan) => MergeRequest.Merge({ plan }) }),
		Option.some,
	);
};

const withoutQuery = Str.replace(/[?#].*$/u, "");

const withoutHost = Str.replace(/^(?:https?:\/\/[^/]+)?\/*/iu, "");

const endpointOf = (target: string) => withoutHost(withoutQuery(target));

const prOrRefEndpoint = /^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)\/(?:pulls|git\/refs(?:\/.*)?)\/?$/iu;

const methodOf = (values: Values) => {
	const named = Arr.last(values("-X", "--method"));

	if (Option.isSome(named)) {
		return Str.toLowerCase(named.value);
	}

	return Arr.isReadonlyArrayNonEmpty(values("-f", "--raw-field", "-F", "--field", "--input")) ? "post" : "get";
};

const graphqlEndpoint = /(?:^|\/)graphql\/?$/iu;

const apiRequestOf = (argv: ReadonlyArray<string>) => {
	const { positionals, flags } = parsed(argv, apiValueFlags);
	const [target = ""] = withoutFirst(unwrapped(positionals), "api");
	const endpoint = endpointOf(target);

	return { endpoint, values: valuesOf(flags), graphql: graphqlEndpoint.test(endpoint) };
};

const readsFile = /^[^=]*=@/u;

const readsQueryFromFile = (values: Values) =>
	Arr.isReadonlyArrayNonEmpty(values("--input")) ||
	Arr.some(values("-F", "--field"), (field) => readsFile.test(field));

const restMerge = /pulls\/[^/]+\/merge/u;

const apiMergeOf = (argv: ReadonlyArray<string>): Option.Option<MergeRequest> => {
	const { endpoint, graphql, values } = apiRequestOf(argv);
	const mentions = (mutation: string) => graphql && Arr.some(argv, Str.includes(mutation));

	if (graphql && readsQueryFromFile(values)) {
		return Option.some(
			refuse([
				"merge gate: the gate cannot read a GraphQL query from a file or stdin.",
				"Pass the query inline with `-f query=...`, so the gate can read the mutation it names.",
			]),
		);
	}

	if (mentions("enablePullRequestAutoMerge")) {
		return Option.some(deferred("<number>"));
	}

	return restMerge.test(endpoint) || mentions("mergePullRequest")
		? Option.some(
				refuse([
					"merge gate: the gate does not merge through `gh api`.",
					"Run `gh pr merge <number> --squash` instead. The gate pins it to the head it checked.",
					"Read whether it merged with `gh pr view <number> --json state,mergedAt`.",
				]),
			)
		: Option.none();
};

const apiWritesPrOrRef = (argv: ReadonlyArray<string>) => {
	const { endpoint, values, graphql } = apiRequestOf(argv);

	if (graphql) {
		return Arr.some(argv, Str.includes("createPullRequest"));
	}

	return methodOf(values) !== "get" && prOrRefEndpoint.test(endpoint);
};

const publishingPrCommands: ReadonlySet<string | undefined> = new Set(["create", "new", "merge"]);

const publishingStackCommands: ReadonlySet<string | undefined> = new Set([
	"link",
	"merge",
	"push",
	"submit",
	"sync",
	"unstack",
	"delete",
]);

const publishes = ([command, sub]: ReadonlyArray<string>) =>
	(command === "pr" && publishingPrCommands.has(sub)) || (command === "stack" && publishingStackCommands.has(sub));

const callsApi = (words: ReadonlyArray<ReadonlyArray<string>>) => Arr.some(words, ([command]) => command === "api");

export const publishesPr = (argv: ReadonlyArray<string>) => {
	const words = wordsOf(argv);

	if (Arr.some(words, publishes)) {
		return true;
	}

	return callsApi(words) && (Option.isSome(apiMergeOf(argv)) || apiWritesPrOrRef(argv));
};

const names =
	(command: string, sub: string) =>
	([first, second]: ReadonlyArray<string>) =>
		first === command && second === sub;

export const mergeRequestOf = (argv: ReadonlyArray<string>): Option.Option<MergeRequest> => {
	const words = wordsOf(argv);

	if (Arr.some(words, names("pr", "merge"))) {
		const unreadable = (why: string) =>
			Option.some(refuse([`merge gate: ${why}.`, "The gate refuses a merge it cannot read in full."]));

		const prMergeArgv = withoutFirst(withoutFirst(argv, "pr"), "merge");

		return Result.match(prMergeArgsOf(prMergeArgv), {
			onFailure: unreadable,
			onSuccess: prMergeOf,
		});
	}

	if (Arr.some(words, names("stack", "merge"))) {
		return Option.some(
			refuse([
				"merge gate: `gh stack merge` is refused because it cannot pin each pull request to a verified head.",
				"Merge one pull request at a time with `gh pr merge <number> --squash`.",
			]),
		);
	}

	return callsApi(words) ? apiMergeOf(argv) : Option.none();
};
