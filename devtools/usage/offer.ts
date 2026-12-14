import type { SystemMessage } from "@earendil-works/pi-ai";
import * as Str from "effect/String";

import { listedIn } from "./listed.ts";

export type Role = "root" | "worker" | "owner" | "leaf" | "delegate" | "none";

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

const roleIn = (preamble: string): Role => {
	if (Str.includes("You are a worker. Your final reply goes to your parent.")(preamble)) {
		return "worker";
	}

	const role = roleOf(roleBlock(preamble));

	if (role !== "none") {
		return role;
	}

	return Str.startsWith("You're my engineering partner.")(Str.trimStart(preamble)) ? "root" : "none";
};

export const noOffer: Offer = { listed: new Set(), role: "none" };

export const offerOf = ({ sections }: SystemMessage): Offer => {
	const preamble = sections?.["preamble"] ?? "";

	return { listed: listedIn(`${preamble}\n${sections?.["skills"] ?? ""}`), role: roleIn(preamble) };
};
