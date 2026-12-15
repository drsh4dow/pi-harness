import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Reserve, Reserved, Sku, SoldOut } from "./Reserve.command.ts";
import { Actor, CurrentActor } from "./Session.middleware.ts";

export class Stock extends Domain.Aggregate("Stock", {
	id: Sku,
	state: Schema.Struct({ remaining: Schema.Int, reservedBy: Schema.NullOr(Actor) }),
	initial: { remaining: 1, reservedBy: null },
	commands: [Reserve],
	keyOf: (command) => command.sku,
	decide: {
		Reserve: Effect.fn(function* (stock) {
			if (stock.remaining === 0) return yield* new SoldOut();
			return [new Reserved({ by: yield* CurrentActor })];
		}),
	},
	evolve: {
		Reserved: (stock, event) => ({ remaining: stock.remaining - 1, reservedBy: event.by }),
	},
	invariants: {
		NeverOversold: (stock) => stock.remaining >= 0,
	},
	transitions: {
		OneUnitPerReservation: ({ before, after, events }) => after.remaining === before.remaining - events.length,
	},
}) {}

export class Shop extends Domain.Model("Shop", { aggregates: [Stock] }) {}
