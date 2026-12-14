import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";

import { git } from "#src/client/git/index.ts";
import { publishAllowed, publishRefusal } from "#src/features/publish/gate/index.ts";
import { linesOf } from "#src/primitives/text.ts";
import { type PushPlan, destinationOf, invocationOf, pushPlanOf } from "./plan.ts";
import { type Repository, pushesToLocalPath, refusalOf } from "./verdict.ts";

type GitServices = Effect.Services<ReturnType<typeof git>>;

type Ask = (args: ReadonlyArray<string>) => Effect.Effect<Option.Option<string>, never, GitServices>;

type Setting = readonly [key: string, value: string];

const settingsOf = (listed: string) =>
	Arr.map(Arr.filter(Str.split(listed, "\0"), Str.isNonEmpty), (entry): Setting => {
		const [key, ...value] = Str.split(entry, "\n");

		return [key, Arr.join(value, "\n")];
	});

const remoteKey = /^remote\.(?<name>.+)\.(?:url|pushurl)$/u;

const defaultRemoteOf = (settings: ReadonlyArray<Setting>) => {
	const names = Arr.flatMap(settings, ([key]) => {
		const name = remoteKey.exec(key)?.groups?.["name"];

		return name === undefined ? [] : [name];
	});

	const [sole, ...others] = Arr.dedupe(names);

	return sole !== undefined && others.length === 0 ? sole : "origin";
};

type Rewrite = readonly [prefix: string, base: string];

const rewritesOf = (settings: ReadonlyArray<Setting>, key: RegExp) => {
	const rewrites = Arr.flatMap(settings, ([name, prefix]): ReadonlyArray<Rewrite> => {
		const base = key.exec(name)?.groups?.["base"];

		return base === undefined ? [] : [[prefix, base]];
	});

	const bases = Arr.dedupe(Arr.map(rewrites, ([, base]) => base));

	return Arr.flatMap(bases, (base) => Arr.filter(rewrites, ([, other]) => other === base));
};

const longestRewrite = (rewrites: ReadonlyArray<Rewrite>, url: string) =>
	Arr.reduce(
		Arr.filter(rewrites, ([prefix]) => Str.startsWith(prefix)(url)),
		Option.none<Rewrite>(),
		(longest, rewrite) =>
			Option.exists(longest, ([prefix]) => prefix.length >= rewrite[0].length) ? longest : Option.some(rewrite),
	);

const rewrittenFor = (settings: ReadonlyArray<Setting>) => (url: string) => {
	const pushRewrite = longestRewrite(rewritesOf(settings, /^url\.(?<base>.+)\.pushinsteadof$/u), url);

	const rewrite = Option.orElse(pushRewrite, () =>
		longestRewrite(rewritesOf(settings, /^url\.(?<base>.+)\.insteadof$/u), url),
	);

	return Option.match(rewrite, {
		onNone: () => url,
		onSome: ([prefix, base]) => `${base}${Str.slice(prefix.length)(url)}`,
	});
};

const repositoryOf = (plan: PushPlan, ask: Ask) =>
	Effect.gen(function* () {
		const head = yield* ask(["symbolic-ref", "--quiet", "HEAD"]);
		const listed = yield* ask(["config", "--list", "-z"]);
		const current = Option.map(head, (ref) => Str.replace(/^refs\/heads\//u, "")(Str.trim(ref)));

		const settings = listed.pipe(
			Option.getOrElse(() => ""),
			settingsOf,
		);

		const all = (key: string) => Arr.flatMap(settings, ([name, value]) => (name === key ? [value] : []));
		const last = (key: string) => Arr.last(all(key));
		const ofBranch = (key: string) => Option.flatMap(current, (branch) => last(`branch.${branch}.${key}`));
		const named = [plan.remote, ofBranch("pushremote"), last("remote.pushdefault"), ofBranch("remote")];
		const selected = Option.firstSomeOf(named);
		const remote = Option.getOrElse(selected, () => defaultRemoteOf(settings));
		const urls = yield* ask(["remote", "get-url", "--push", "--all", remote]);
		const unresolved = selected.pipe(Option.toArray, Arr.map(rewrittenFor(settings)));

		return {
			urls: Option.match(urls, { onNone: () => unresolved, onSome: linesOf }),
			current,
			upstream: ofBranch("merge"),
			configured: Arr.map(all(`remote.${remote}.push`), destinationOf),
			pushDefault: last("push.default"),
		} satisfies Repository;
	});

const aliasDepth = 10;

interface Call {
	readonly argv: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string>>;
	readonly depth: number;
	readonly mayPublish: boolean;
}

const refusalIn = ({ argv, env, depth, mayPublish }: Call): Effect.Effect<Option.Option<string>, never, GitServices> =>
	Effect.gen(function* () {
		const { globals, command, args } = invocationOf(argv);
		const ask: Ask = (asked) => Effect.option(git({ args: [...globals, ...asked], env }));

		if (Option.isNone(command)) {
			return Option.none();
		}

		if (command.value === "push") {
			const plan = pushPlanOf(args);

			if (Option.isNone(plan)) {
				return Option.none();
			}

			const repository = yield* repositoryOf(plan.value, ask);

			if (!mayPublish && !pushesToLocalPath(repository)) {
				return Option.some(publishRefusal);
			}

			return refusalOf({ plan: plan.value, repository });
		}

		const alias = depth > 0 ? yield* ask(["config", "--get", `alias.${command.value}`]) : Option.none();

		if (Option.isNone(alias) || Str.startsWith("!")(Str.trim(alias.value))) {
			return Option.none();
		}

		const words = Arr.filter(Str.split(Str.trim(alias.value), /\s+/u), Str.isNonEmpty);

		return yield* refusalIn({ argv: [...globals, ...words, ...args], env, depth: depth - 1, mayPublish });
	});

export const pushRefusal = ({
	argv,
	env,
}: {
	readonly argv: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string | undefined>>;
}): Effect.Effect<Option.Option<string>, never, GitServices> => {
	const gitEnv = Rec.filterMap(env, (value, key) =>
		value !== undefined && Str.startsWith("GIT_")(key) ? Result.succeed(value) : Result.failVoid,
	);

	return refusalIn({ argv, env: gitEnv, depth: aliasDepth, mayPublish: publishAllowed(env) });
};
