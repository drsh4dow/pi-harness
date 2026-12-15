import * as AI from "@alchemy.run/ai";
import * as Domain from "@alchemy.run/domain";
import * as Layer from "effect/Layer";
import { ShopApi } from "#domain/Shop.api.ts";
import { Shop } from "#domain/Shop.model.ts";
import { scriptedBuyer } from "./Buyer.process.ts";
import { sessions } from "./Session.ts";

export function makeShop() {
	const human = `Bearer ${crypto.randomUUID()}`;
	const assistant = `Bearer ${crypto.randomUUID()}`;
	const stock = Shop.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory));
	const api = ShopApi.layerClientInProcess.pipe(Layer.provideMerge(Layer.merge(stock, sessions(human, assistant))));
	return {
		humanHeaders: { authorization: human },
		live: AI.layerInMemory(scriptedBuyer(assistant)).pipe(Layer.provideMerge(api)),
	};
}
