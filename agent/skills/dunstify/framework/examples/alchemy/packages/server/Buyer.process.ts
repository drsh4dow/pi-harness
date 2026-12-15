import * as AI from "@alchemy.run/ai";
import * as Effect from "effect/Effect";
import { ShopApi } from "#domain/Shop.api.ts";

export class Buyer extends AI.Process<Buyer>()("Buyer", {}) {}

export const scriptedBuyer = (authorization: string) =>
	AI.scripted(
		Buyer,
		Effect.map(
			ShopApi.Client,
			(client) => () =>
				client.Reserve({ sku: "last" }, { headers: { authorization } }).pipe(
					Effect.as("Reserved"),
					Effect.catchTag("SoldOut", () => Effect.succeed("SoldOut")),
					Effect.orDie,
				),
		),
	);
