import * as EffectUI from "@alchemy.run/domain/EffectUI";
import * as Schema from "effect/Schema";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";
import { ShopApi } from "#domain/Shop.api.ts";

const shop = EffectUI.make(ShopApi);
const Message = UiSchema.TaggedEnum({ Pressed: {}, Settled: { status: Schema.String } });

export const Reserve = Html.component({
	name: "Reserve",
	model: Schema.String,
	message: Message,
})
	.make({
		init: () => "",
		update: {
			Pressed: ($) =>
				$.model !== ""
					? $.model
					: $.set("Reserving…").run(
							shop.Reserve.make({ input: { sku: "last" } }).pipe(
								Command.match({
									onSuccess: () => Message.Settled({ status: "Reserved" }),
									onFailure: (failure) =>
										Message.Settled({
											status:
												failure._tag === "Rejected"
													? "Sold out"
													: failure._tag === "Denied"
														? "Not authorized"
														: "Reservation unconfirmed",
										}),
								}),
							),
						),
			Settled: (_, { status }) => status,
		},
		view: (h, status) =>
			h.section(
				Button(h, { props: { disabled: status !== "", focusableWhenDisabled: true }, onPress: Message.Pressed() })
					.class("rounded-md bg-action px-4 py-2 text-on-action data-disabled:opacity-60")
					.children("Reserve"),
				h.p.attr("role", "status").children(status),
			),
	})
	.pipe(Component.provide(shop.layer));
