import { CommandHeaders } from "@alchemy.run/domain/EffectUI";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { expect, test } from "bun:test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { Stock } from "#domain/Shop.model.ts";
import { Buyer } from "#server/Buyer.process.ts";
import { makeShop } from "#server/Shop.ts";
import { Reserve } from "#web/Reserve.ts";

for (const first of ["human", "assistant", "anonymous"]) {
	test(`Reserve button through the in-process API: ${first} first`, () => {
		const shop = makeShop();
		const host = Layer.mergeAll(
			TestHost.layer(),
			Layer.succeed(CommandHeaders, { get: () => Effect.succeed(first === "anonymous" ? {} : shop.humanHeaders) }),
		).pipe(Layer.provideMerge(shop.live));
		return Effect.gen(function* () {
			const buyer = (yield* Buyer).get("last");
			const ask = buyer.prompt("Reserve the last unit");
			const play = yield* HtmlPlay.make(Reserve, {});
			if (first === "assistant") expect((yield* ask).text).toBe("Reserved");
			yield* play.click("Reserve");
			const status = first === "anonymous" ? "Not authorized" : first === "assistant" ? "Sold out" : "Reserved";
			yield* play.expect(HtmlLocator.role("status")).toHaveText(status);
			if (first !== "assistant") expect((yield* ask).text).toBe(first === "human" ? "SoldOut" : "Reserved");
			expect(yield* (yield* Stock).get("last")).toEqual({
				remaining: 0,
				reservedBy: first === "human" ? "human" : "assistant",
			});
		}).pipe(Effect.scoped, Effect.provide(host), Effect.provide(RuntimeContext.phantom), Effect.runPromise);
	});
}
