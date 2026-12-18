import type { SystemMessage, Usage } from "@earendil-works/pi-ai";
import type { FileEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { listedIn } from "./listed.ts";

export type Role = "root" | "worker" | "owner" | "leaf" | "delegate" | "none";

export interface Offer {
	readonly listed: ReadonlySet<string> | "unknown";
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

	const opening = Str.trimStart(preamble);

	return Str.startsWith("You're my engineering partner.")(opening) ||
		Str.startsWith("You are a coding agent operating inside a custom harness.")(opening)
		? "root"
		: "none";
};

export const offerOf = ({ sections }: SystemMessage): Offer => {
	const preamble = sections?.["preamble"] ?? "";
	const tagged = Str.endsWith("<!-- pi-routing:v1 -->")(Str.trimEnd(preamble));

	return {
		listed: tagged ? listedIn(`${preamble}\n${sections?.["skills"] ?? ""}`) : "unknown",
		role: roleIn(preamble),
	};
};

const reachedModel = (usage: Usage | undefined) =>
	usage !== undefined && usage.input + usage.cacheRead + usage.cacheWrite > 0;

interface Projection {
	readonly sections: SystemMessage["sections"];
	readonly offer: Offer;
}

const project = (prior: Projection | undefined, entry: FileEntry): Projection | undefined => {
	if (entry.type === "compaction" && entry.systemMessage !== undefined) {
		return { sections: entry.systemMessage.sections, offer: offerOf(entry.systemMessage) };
	}

	if (entry.type !== "message" || entry.message.role !== "system") {
		return prior;
	}

	const sections = { ...prior?.sections, ...entry.message.sections };

	return { sections, offer: offerOf({ ...entry.message, sections }) };
};

export const offersIn = (entries: ReadonlyArray<FileEntry>): Offer => {
	const branches = new Map<string, Projection>();
	const listed = new Set<string>();
	let role: Role = "none";
	let verified = false;

	for (const entry of Arr.filter(entries, (value) => value.type !== "session")) {
		const parent = entry.parentId === null ? undefined : branches.get(entry.parentId);
		const current = project(parent, entry);

		if (current !== undefined) {
			branches.set(entry.id, current);
			({ role } = current.offer);
		}

		if (entry.type === "message" && entry.message.role === "assistant" && reachedModel(entry.message.usage)) {
			const keys = current?.offer.listed ?? "unknown";

			if (keys !== "unknown") {
				verified = true;

				for (const key of keys) {
					listed.add(key);
				}
			}
		}
	}

	return { listed: verified ? listed : "unknown", role };
};
