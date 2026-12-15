import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import ShopWorker from "./packages/server/ShopWorker.ts";

export default Alchemy.Stack(
	"Shop",
	{ providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()), state: Alchemy.localState() },
	Effect.gen(function* () {
		const shop = yield* ShopWorker;
		return { worker: shop.workerName };
	}),
);
