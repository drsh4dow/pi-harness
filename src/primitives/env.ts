import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

export const variable = (env: Readonly<Record<string, string | undefined>>) => (name: string) =>
	Option.liftPredicate(env[name] ?? "", Str.isNonEmpty);

export const withoutTrailingSlash = Str.replace(/\/+$/u, "");

export const pathWithFirst = (folder: string) => (path: string | undefined) => {
	const first = withoutTrailingSlash(folder);
	const rest = path === undefined || path === "" ? [] : Str.split(path, ":");

	return Arr.join([first, ...Arr.filter(rest, (entry) => withoutTrailingSlash(entry) !== first)], ":");
};

export const cacheHomeOf = (env: Readonly<Record<string, string | undefined>>): Option.Option<string> =>
	Option.orElse(variable(env)("XDG_CACHE_HOME"), () => Option.map(variable(env)("HOME"), (home) => `${home}/.cache`));
