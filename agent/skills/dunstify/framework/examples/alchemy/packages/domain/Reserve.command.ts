import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { Actor, Session } from "./Session.middleware.ts";

export const Sku = Schema.Literal("last");
export class Reserved extends Domain.Event("Reserved", { by: Actor }) {}
export class SoldOut extends Domain.Rejection("SoldOut") {}
export class Reserve extends Domain.Command("Reserve", {
	input: { sku: Sku },
	middleware: [Session],
	events: [Reserved],
	rejects: [SoldOut],
}) {}
