import type { SystemMessage, Usage } from "@earendil-works/pi-ai";
import type { FileEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agyProvider } from "#src/client/agy/index.ts";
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

const Key = Schema.String.check(Schema.isPattern(/^(?:skill|playbook|principle):[^:\s/]+$/u));

export const Receipt = Schema.Struct({
	version: Schema.Literal(1),
	launchId: Schema.NonEmptyString,
	piSessionId: Schema.NonEmptyString,
	startedAt: Schema.String,
	role: Schema.Literals(["root", "worker"]),
	keys: Schema.Array(Key),
});

export type Receipt = typeof Receipt.Type;

interface Launch extends Offer {
	readonly started: number;
}

const launchesFor = (header: FileEntry | undefined, receipts: ReadonlyArray<Receipt>): ReadonlyArray<Launch> => {
	if (header?.type !== "session") {
		return [];
	}

	const matches = Arr.flatMap(receipts, ({ piSessionId, startedAt, keys, role }) => {
		const started = Date.parse(startedAt);

		return piSessionId === header.id && started >= Date.parse(header.timestamp)
			? [{ started, role, listed: new Set(keys) }]
			: [];
	});

	return Arr.sort(
		matches,
		Order.mapInput(Order.Number, (launch: Launch) => launch.started),
	);
};

const acpAt = (launches: ReadonlyArray<Launch>, timestamp: string) => {
	const at = Date.parse(timestamp);

	return Option.getOrUndefined(Arr.findLast(launches, (launch) => launch.started <= at));
};

export const offersIn = ({
	entries,
	receipts,
}: {
	readonly entries: ReadonlyArray<FileEntry>;
	readonly receipts: ReadonlyArray<Receipt>;
}): Offer => {
	const launches = launchesFor(entries[0], receipts);
	const branches = new Map<string, Projection>();
	const verified = new Set<ReadonlySet<string>>();
	let role: Role = "none";

	for (const entry of Arr.filter(entries, (value) => value.type !== "session")) {
		const parent = entry.parentId === null ? undefined : branches.get(entry.parentId);
		const current = project(parent, entry);

		if (current !== undefined) {
			branches.set(entry.id, current);
		}

		if (entry.type === "message" && entry.message.role === "assistant") {
			const acp = entry.message.provider === agyProvider;
			const offer = acp ? acpAt(launches, entry.timestamp) : current?.offer;

			role = offer?.role ?? role;

			if (offer !== undefined && offer.listed !== "unknown" && (acp || reachedModel(entry.message.usage))) {
				verified.add(offer.listed);
			}
		}
	}

	return { listed: verified.size === 0 ? "unknown" : new Set(Arr.flatMap([...verified], (keys) => [...keys])), role };
};
