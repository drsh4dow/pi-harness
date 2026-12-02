import type { SystemMessage } from "@earendil-works/pi-ai";
import * as Str from "effect/String";

import { listedIn } from "#src/features/guide-gate/index.ts";

export type Role = "root" | "owner" | "leaf" | "delegate" | "none";

export interface Offer {
	readonly listed: ReadonlySet<string>;
	readonly role: Role;
}

const roleBlock = (text: string) => /<role[ >][\s\S]*?<\/role>/u.exec(text)?.[0] ?? "";

const roleOf = (block: string): Role => {
	const opening = Str.slice("<role>\n".length, 40)(block);

	if (Str.startsWith("You work for")(opening)) {
		return "root";
	}

	if (Str.startsWith("You own")(opening) || Str.includes("an owner")(opening)) {
		return "owner";
	}

	if (Str.includes("a leaf")(opening)) {
		return "leaf";
	}

	return Str.includes("a delegate")(opening) ? "delegate" : "none";
};

export const noOffer: Offer = { listed: new Set(), role: "none" };

export const offerOf = ({ sections }: SystemMessage): Offer => {
	const preamble = sections?.["preamble"] ?? "";

	return { listed: listedIn(`${preamble}\n${sections?.["skills"] ?? ""}`), role: roleOf(roleBlock(preamble)) };
};
