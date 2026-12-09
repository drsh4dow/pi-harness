import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Option from "effect/Option";

export const valueAfter: {
	(flag: string): (argv: ReadonlyArray<string>) => Option.Option<string>;
	(argv: ReadonlyArray<string>, flag: string): Option.Option<string>;
} = Function.dual(2, (argv: ReadonlyArray<string>, flag: string) =>
	Option.flatMap(
		Arr.findFirstIndex(argv, (word) => word === flag),
		(at) => Arr.get(argv, at + 1),
	),
);
