import * as Option from "effect/Option";
import * as Str from "effect/String";

export const variable = (env: Readonly<Record<string, string | undefined>>) => (name: string) =>
	Option.liftPredicate(env[name] ?? "", Str.isNonEmpty);
