import * as Domain from "@alchemy.run/domain";
import { Shop } from "./Shop.model.ts";

export class ShopApi extends Domain.Api("ShopApi", {
	model: Shop,
	commands: ["Reserve"],
	views: [],
	queries: [],
	streams: [],
}) {}
