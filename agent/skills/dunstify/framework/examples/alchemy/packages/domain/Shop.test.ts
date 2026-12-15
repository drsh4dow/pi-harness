import { Story } from "@alchemy.run/domain/Story";
import { test } from "bun:test";
import * as Effect from "effect/Effect";
import { Reserve, Reserved, SoldOut } from "./Reserve.command.ts";
import { CurrentActor } from "./Session.middleware.ts";
import { Shop, Stock } from "./Shop.model.ts";

test("Domain.Verify proves no overselling and one unit consumed per reservation", async () => {
	await Bun.$`node ${import.meta.dir}/Shop.verify.ts`;
}, 30_000);

const story = Story.make(Shop);
const stock = Stock.ref("last");

test("a second reservation emits no event and leaves the first reservation intact", () =>
	Effect.runPromise(
		story(
			Story.provide(CurrentActor, "human"),
			Story.when(new Reserve({ sku: stock.id })),
			Story.then(stock, new Reserved({ by: "human" })),
			Story.provide(CurrentActor, "assistant"),
			Story.when(new Reserve({ sku: stock.id })),
			Story.rejected(new SoldOut()),
			Story.then(stock),
			Story.state(stock, { remaining: 0, reservedBy: "human" }),
		),
	));
