import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { ShopApi } from "#domain/Shop.api.ts";
import { Shop } from "#domain/Shop.model.ts";
import { sessions } from "./Session.ts";

const stock = Shop.layer(Layer.empty).pipe(Layer.provide(DomainCloudflare.layerDurableObjects()));

export default class ShopWorker extends Cloudflare.Worker<ShopWorker>()(
	"ShopWorker",
	{ main: import.meta.url, workersDev: false },
	Effect.gen(function* () {
		const token = yield* Config.schema(Schema.Redacted(Schema.NonEmptyString), "SHOP_TOKEN");
		const api = yield* ShopApi.pipe(Effect.provide(sessions(`Bearer ${Redacted.value(token)}`)));
		return { fetch: api.fetch };
	}).pipe(Effect.provide(stock)),
) {}
