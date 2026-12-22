import { Context, Effect, Layer } from "effect";
import { MissingPoint } from "./missing-point.ts";
import type { Point } from "./point.ts";

const firstRow = 0;

class Grid extends Context.Service<
	Grid,
	{
		readonly lookup: (row: number) => Effect.Effect<typeof Point.Type, MissingPoint>;
	}
>()("example/Grid") {
	public static readonly layer = Layer.succeed(Grid, {
		lookup: (row) => {
			if (row < firstRow) {
				return Effect.fail(new MissingPoint({ row }));
			}

			return Effect.succeed({ column: 0, row });
		},
	});
}

const origin = Effect.gen(function* locateOrigin() {
	const grid = yield* Grid;

	return yield* grid.lookup(firstRow);
}).pipe(Effect.provide(Grid.layer));

export { Grid, origin };
