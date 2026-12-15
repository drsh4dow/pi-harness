import { Story } from "@alchemy.run/domain/Story";
import * as Verify from "@alchemy.run/domain/Verify";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import { ShopApi } from "./Shop.api.ts";
import { Shop } from "./Shop.model.ts";

await Effect.runPromise(
	Verify.model(Shop, {
		apis: [ShopApi],
		story: Story.make(Shop),
		require: { proved: ["Stock.NeverOversold", "Stock.OneUnitPerReservation"] },
	}).pipe(Effect.provide(NodeServices.layer)),
);
