import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Str from "effect/String";

export type Destination = Data.TaggedEnum<{
	Branch: { readonly name: string };
	Pattern: { readonly glob: string };
	Current: { readonly source: string };
	Matching: { readonly refspec: string };
	Other: { readonly ref: string };
}>;

export const Destination = Data.taggedEnum<Destination>();

export interface PushPlan {
	readonly remote: Option.Option<string>;
	readonly destinations: ReadonlyArray<Destination>;
	readonly all: boolean;
	readonly mirror: boolean;
	readonly tags: boolean;
}

export interface Invocation {
	readonly globals: ReadonlyArray<string>;
	readonly command: Option.Option<string>;
	readonly args: ReadonlyArray<string>;
}

const globalsWithValue = new Set([
	"-C",
	"-c",
	"--git-dir",
	"--work-tree",
	"--namespace",
	"--config-env",
	"--super-prefix",
	"--attr-source",
]);

const informational = /^(?:-h|--help|-v|--version|--exec-path|--html-path|--man-path|--info-path|--list-cmds=.*)$/u;

const commandAt = (argv: ReadonlyArray<string>, at: number): number => {
	const token = argv[at];

	if (token === undefined || !Str.startsWith("-")(token)) {
		return at;
	}

	return commandAt(argv, globalsWithValue.has(token) ? at + 2 : at + 1);
};

export const invocationOf = (argv: ReadonlyArray<string>): Invocation => {
	const at = commandAt(argv, 0);
	const globals = Arr.take(argv, at);
	const command = Option.fromUndefinedOr(argv[at]);

	if (Option.isNone(command) || Arr.some(globals, (global) => informational.test(global))) {
		return { globals, command: Option.none(), args: [] };
	}

	return { globals, command, args: Arr.drop(argv, at + 1) };
};

const longOptions = [
	"verbose",
	"quiet",
	"repo",
	"all",
	"branches",
	"mirror",
	"delete",
	"tags",
	"dry-run",
	"porcelain",
	"force",
	"force-with-lease",
	"force-if-includes",
	"recurse-submodules",
	"thin",
	"receive-pack",
	"exec",
	"set-upstream",
	"progress",
	"prune",
	"no-verify",
	"verify",
	"follow-tags",
	"signed",
	"atomic",
	"push-option",
	"ipv4",
	"ipv6",
	"help",
];

const valued = new Set(["repo", "recurse-submodules", "receive-pack", "exec", "push-option"]);

const shortNames = new Map([
	["d", "delete"],
	["h", "help"],
]);

interface Flag {
	readonly name: string;
	readonly value: string;
	readonly on: boolean;
}

interface Read {
	readonly options: ReadonlyArray<Flag>;
	readonly positionals: ReadonlyArray<string>;
}

interface LongName {
	readonly name: string;
	readonly on: boolean;
}

const longNameOf = (written: string): LongName => {
	if (longOptions.includes(written)) {
		return { name: written, on: true };
	}

	if (Str.startsWith("no-")(written)) {
		return { name: longNameOf(Str.slice(3)(written)).name, on: false };
	}

	const candidates = Arr.filter(longOptions, Str.startsWith(written));

	return { name: candidates.length === 1 ? (candidates[0] ?? written) : written, on: true };
};

type Taken = readonly [ReadonlyArray<Flag>, ReadonlyArray<string>];

const longOf = (token: string, rest: ReadonlyArray<string>): Taken => {
	const body = Str.slice(2)(token);
	const equals = Str.indexOf("=")(body);

	if (Option.isSome(equals)) {
		const { name, on } = longNameOf(Str.slice(0, equals.value)(body));

		return [[{ name, on, value: Str.slice(equals.value + 1)(body) }], rest];
	}

	const { name, on } = longNameOf(body);

	if (on && valued.has(name)) {
		return [[{ name, on, value: rest[0] ?? "" }], Arr.drop(rest, 1)];
	}

	return [[{ name, on, value: "" }], rest];
};

const shortsOf = (letters: string, rest: ReadonlyArray<string>): Taken => {
	const letter = Str.slice(0, 1)(letters);
	const after = Str.slice(1)(letters);

	if (letter === "") {
		return [[], rest];
	}

	if (letter === "o") {
		return after === ""
			? [[{ name: "push-option", on: true, value: rest[0] ?? "" }], Arr.drop(rest, 1)]
			: [[{ name: "push-option", on: true, value: after }], rest];
	}

	const [more, left] = shortsOf(after, rest);

	return [[{ name: shortNames.get(letter) ?? letter, on: true, value: "" }, ...more], left];
};

const read = (args: ReadonlyArray<string>): Read => {
	const [token, ...rest] = args;

	if (token === undefined) {
		return { options: [], positionals: [] };
	}

	if (token === "--" || token === "--end-of-options") {
		return { options: [], positionals: rest };
	}

	if (token === "-" || !Str.startsWith("-")(token)) {
		const after = read(rest);

		return { ...after, positionals: [token, ...after.positionals] };
	}

	const [options, left] = Str.startsWith("--")(token) ? longOf(token, rest) : shortsOf(Str.slice(1)(token), rest);
	const after = read(left);

	return { ...after, options: [...options, ...after.options] };
};

const branchOf = (ref: string): Destination => {
	if (Str.startsWith("refs/")(ref) && !Str.startsWith("refs/heads/")(ref)) {
		return Destination.Other({ ref });
	}

	const name = Str.replace(/^(?:refs\/)?heads\//u, "")(ref);

	return Str.includes("*")(name) ? Destination.Pattern({ glob: name }) : Destination.Branch({ name });
};

export const destinationOf = (refspec: string): Destination => {
	const spec = Str.replace(/^\+/u, "")(refspec);
	const colon = Str.indexOf(":")(spec);

	if (spec === ":") {
		return Destination.Matching({ refspec });
	}

	const source = Option.match(colon, { onNone: () => spec, onSome: (at) => Str.slice(0, at)(spec) });
	const target = Option.match(colon, { onNone: () => "", onSome: (at) => Str.slice(at + 1)(spec) });

	if (target !== "") {
		return branchOf(target);
	}

	return source === "HEAD" || source === "@" ? Destination.Current({ source }) : branchOf(source);
};

export const pushPlanOf = (args: ReadonlyArray<string>): Option.Option<PushPlan> => {
	const { options, positionals } = read(args);

	const named = (...names: ReadonlyArray<string>) =>
		Option.exists(
			Arr.findLast(options, ({ name }) => names.includes(name)),
			({ on }) => on,
		);

	if (named("help")) {
		return Option.none();
	}

	const deleting = named("delete");
	const [repository, ...refspecs] = positionals;
	const repo = Arr.findLast(options, ({ name, on }) => on && name === "repo");
	const toDelete = (refspec: string) => (deleting ? `:${refspec}` : refspec);

	const kept = Arr.map(
		Arr.filter(refspecs, (refspec) => !Str.startsWith("^")(refspec)),
		toDelete,
	);

	return Option.some({
		remote: Option.orElse(Option.fromUndefinedOr(repository), () => Option.map(repo, ({ value }) => value)),
		destinations: Arr.map(kept, destinationOf),
		all: named("all", "branches"),
		mirror: named("mirror"),
		tags: named("tags"),
	});
};
