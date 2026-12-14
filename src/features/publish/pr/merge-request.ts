import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Str from "effect/String";

export type MergeRequest = Data.TaggedEnum<{
	Merge: { readonly pr: string };
	Refuse: { readonly why: string };
}>;

export const MergeRequest = Data.taggedEnum<MergeRequest>();

const prMergeValueFlags: ReadonlySet<string> = new Set([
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

	if (valueFlags.has(short)) {
		return attached === ""
			? [[short, rest[0] ?? ""], Arr.drop(rest, 1)]
			: [[short, Str.replace(/^=/u, "")(attached)], rest];
	}

	if (Str.startsWith("=")(attached)) {
		return [[short, Str.slice(1)(attached)], rest];
	}

	// Like gh, read the rest of a bundle such as -iXPOST as more short options: -i, then -XPOST.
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
		const { positionals, flags } = parsed(withoutFirst(withoutFirst(argv, "pr"), "merge"), prMergeValueFlags);

		return prMergeOf(positionals[0], valuesOf(flags));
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
