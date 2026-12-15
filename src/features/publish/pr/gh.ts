import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { publishAllowed, publishRefusal } from "#src/features/publish/gate/index.ts";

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

const apiRefusal = (argv: ReadonlyArray<string>, mayPublish: boolean): Option.Option<string> => {
	const { endpoint, graphql, values } = apiRequestOf(argv);
	const mentions = (mutation: string) => graphql && Arr.some(argv, Str.includes(mutation));

	if (graphql && readsQueryFromFile(values)) {
		return Option.some(
			mayPublish ? "Pass the GraphQL query inline with `-f query=...`, not from a file or stdin." : publishRefusal,
		);
	}

	if (restMerge.test(endpoint) || mentions("mergePullRequest") || mentions("enablePullRequestAutoMerge")) {
		return Option.some(
			mayPublish ? "The harness refuses merges through `gh api`. Use `gh pr merge` instead." : publishRefusal,
		);
	}

	const writes = graphql
		? mentions("createPullRequest")
		: methodOf(values) !== "get" && prOrRefEndpoint.test(endpoint);

	return !mayPublish && writes ? Option.some(publishRefusal) : Option.none();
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

export const ghRefusal = ({
	argv,
	env,
}: {
	readonly argv: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string | undefined>>;
}): Option.Option<string> => {
	const invocation = cobraWords(argv);
	const cobra = unwrapped(invocation);
	const words = cobra[0] === "stack" ? [cobra, unwrapped(parsed(argv, stackValueFlags).positionals)] : [cobra];
	const mayPublish = publishAllowed(env);

	if (!mayPublish && Arr.some(words, publishes)) {
		return Option.some(publishRefusal);
	}

	if (invocation[0] !== "pr" && cobra[0] === "pr" && cobra[1] === "merge") {
		return Option.some("Use the built-in `gh pr merge` instead of a `pr` extension.");
	}

	if (Arr.some(words, ([command, sub]) => command === "stack" && sub === "merge")) {
		return Option.some("The harness refuses `gh stack merge`. Merge one pull request at a time with `gh pr merge`.");
	}

	return Arr.some(words, ([command]) => command === "api") ? apiRefusal(argv, mayPublish) : Option.none();
};
