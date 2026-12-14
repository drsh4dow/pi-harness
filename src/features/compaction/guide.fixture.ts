import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Random from "effect/Random";

export const markerOf = (name: string) =>
	Effect.map(Random.nextIntBetween(1_000_000_000, 9_000_000_000), (value) => `${name}-${value.toString(36)}`);

export const denseFiller = ({ seed, words }: { readonly seed: string; readonly words: number }) =>
	Arr.join(
		Arr.makeBy(words, (index) => `${seed}${index.toString(36)}`),
		" ",
	);
