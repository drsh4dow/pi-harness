import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { type ToolCall, contentText } from "@earendil-works/pi-ai";
import { type FileEntry, parseSessionEntries } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { unescaped } from "#src/primitives/text.ts";
import { type GuideEvent, callOf, editedPaths, firedBy, stringArg } from "./events.ts";
import { type GuideOnDisk, type Library, keyOf } from "./guides.ts";
import { type Offer, type Role, noOffer, offerOf } from "./offer.ts";

export type Scope = "product" | "harness" | "trial";

type LoadedBy = "lines" | "path";

interface DelegateCall {
	readonly role: string | undefined;
	readonly continues: boolean;
	readonly model: string | undefined;
	readonly instructionsFile: string | undefined;
}

export interface SessionFacts {
	readonly started: string;
	readonly role: Role;
	readonly scope: Scope;
	readonly listed: ReadonlySet<string>;
	readonly loaded: ReadonlyMap<GuideOnDisk, LoadedBy>;
	readonly events: ReadonlySet<GuideEvent>;
	readonly delegateCalls: ReadonlyArray<DelegateCall>;
}

interface Scan {
	readonly byKey: ReadonlyMap<string, GuideOnDisk>;
	readonly guideByMarker: ReadonlyMap<string, GuideOnDisk>;
	readonly seen: Map<GuideOnDisk, Set<string>>;
	readonly pending: Map<string, GuideOnDisk>;
	readonly read: Set<GuideOnDisk>;
	readonly edited: Set<GuideOnDisk>;
	readonly events: Set<GuideEvent>;
	readonly delegateCalls: Array<DelegateCall>;
	header: { readonly started: string; readonly cwd: string };
	offer: Option.Option<Offer>;
	turns: number;
}

const isMarked = (seen: number, own: number) => seen >= 5 || (own < 6 && seen > 0 && seen >= 0.9 * own);

const foreignLog = '"parentId"';

const nestedTools = new Set(["edit", "write", "delegate"]);

const skillPath = /(?:^|\/)(?:skills|features\/web)\/(?<name>[\w-]+)\/SKILL\.md$/u;
const leafPath = /(?:^|\/)(?<kind>playbook|principle)s\/(?<name>[\w-]+)\.md$/u;

const startedName =
	/(?:^|\/)(?<date>\d{4}-\d{2}-\d{2})T(?<hours>\d{2})-(?<minutes>\d{2})-(?<seconds>\d{2})-(?<millis>\d{3})Z_[^/]*\.jsonl$/u;

const harnessFolders = ["/.pi", "pi-agent/pi"];

const scopeOf = (cwd: string): Scope => {
	if (Str.startsWith("/tmp")(cwd)) {
		return "trial";
	}

	return Arr.some(harnessFolders, (folder) => Str.includes(folder)(cwd)) ? "harness" : "product";
};

const shownByMessage = (message: AgentMessage) => {
	if (message.role === "toolResult" && message.isError) {
		return "";
	}

	if (message.role === "user" || message.role === "toolResult" || message.role === "custom") {
		return contentText(message.content);
	}

	if (message.role === "bashExecution") {
		return message.output;
	}

	return message.role === "branchSummary" || message.role === "compactionSummary" ? message.summary : "";
};

const shownBy = (entry: FileEntry) => {
	if (entry.type === "custom_message") {
		return contentText(entry.content);
	}

	if (entry.type === "compaction") {
		return entry.summary;
	}

	return entry.type === "message" ? shownByMessage(entry.message) : "";
};

const linesOf = (shown: string) => {
	const lines = Str.split(shown, "\n");

	return Str.includes(String.raw`\n`)(shown) ? [...lines, ...Str.split(unescaped(shown), "\n")] : lines;
};

const see = (scan: Scan, shown: string) => {
	if (shown === "" || Str.includes(foreignLog)(shown)) {
		return;
	}

	for (const line of linesOf(shown)) {
		const trimmed = Str.trim(line);
		const guide = scan.guideByMarker.get(trimmed);

		if (guide !== undefined) {
			scan.seen.set(guide, (scan.seen.get(guide) ?? new Set()).add(trimmed));
		}
	}
};

const roleOf = stringArg("role");
const continuesOf = Schema.decodeUnknownOption(Schema.Struct({ continues: Schema.optional(Schema.Unknown) }));
const modelOf = stringArg("model");
const instructionsFileOf = stringArg("instructionsFile");

const delegateOf = (args: ToolCall["arguments"]): DelegateCall => ({
	role: roleOf(args),
	continues: Option.exists(
		continuesOf(args),
		({ continues }) => continues !== undefined && continues !== null && continues !== "",
	),
	model: modelOf(args),
	instructionsFile: instructionsFileOf(args),
});

const guideAt = (scan: Scan, path: string) => {
	const groups = skillPath.exec(path)?.groups ?? leafPath.exec(path)?.groups;

	return groups === undefined ? undefined : scan.byKey.get(`${groups["kind"] ?? "skill"}:${groups["name"]}`);
};

const call = (scan: Scan, tool: string, args: ToolCall["arguments"]) => {
	const each = callOf({ tool, args });

	for (const event of firedBy(each)) {
		scan.events.add(event);
	}

	for (const path of editedPaths(each)) {
		const guide = guideAt(scan, path);

		if (guide !== undefined) {
			scan.edited.add(guide);
		}
	}

	if (tool === "delegate") {
		scan.delegateCalls.push(delegateOf(args));
	}
};

const pathOf = stringArg("path");

const requested = (scan: Scan, block: ToolCall) => {
	if (block.name !== "read") {
		call(scan, block.name, block.arguments);

		return;
	}

	const guide = guideAt(scan, pathOf(block.arguments) ?? "");

	if (guide !== undefined) {
		scan.pending.set(block.id, guide);
	}
};

const callsIn = (scan: Scan, message: AgentMessage) => {
	if (message.role === "assistant") {
		for (const block of message.content) {
			if (block.type === "toolCall") {
				requested(scan, block);
			}
		}
	}

	if (message.role !== "toolResult") {
		return;
	}

	const read = scan.pending.get(message.toolCallId);

	scan.pending.delete(message.toolCallId);

	if (!message.isError && message.toolName === "read" && read !== undefined) {
		scan.read.add(read);
	}

	for (const { name, arguments: args = {}, status } of message.nestedCalls?.calls ?? []) {
		if (nestedTools.has(name)) {
			call(scan, name, args);
		} else if (!message.isError && status === "ok" && name === "read") {
			const guide = guideAt(scan, pathOf(args) ?? "");

			if (guide !== undefined) {
				scan.read.add(guide);
			}
		}
	}
};

const step = (scan: Scan, entry: FileEntry) => {
	see(scan, shownBy(entry));

	if (entry.type === "session") {
		scan.header = { started: entry.timestamp, cwd: entry.cwd };
	}

	if (entry.type === "message" && entry.message.role === "system" && Option.isNone(scan.offer)) {
		scan.offer = Option.some(offerOf(entry.message));
	}

	if (entry.type === "message" && entry.message.role === "assistant") {
		scan.turns += 1;
	}

	if (entry.type === "message") {
		callsIn(scan, entry.message);
	}
};

const loadedOf = ({ seen, read, edited }: Scan) => {
	const loaded = new Map<GuideOnDisk, LoadedBy>();

	for (const guide of new Set([...seen.keys(), ...read])) {
		const marked = isMarked(seen.get(guide)?.size ?? 0, guide.ownLines);

		if (!edited.has(guide) && (marked || read.has(guide))) {
			loaded.set(guide, marked ? "lines" : "path");
		}
	}

	return loaded;
};

const factsFrom = (scan: Scan): SessionFacts => {
	const { listed, role } = Option.getOrElse(scan.offer, () => noOffer);

	return {
		started: scan.header.started,
		role,
		scope: scopeOf(scan.header.cwd),
		listed,
		loaded: loadedOf(scan),
		events: scan.events,
		delegateCalls: scan.delegateCalls,
	};
};

export const startOf = (file: string) => {
	const groups = startedName.exec(file)?.groups;

	return groups === undefined
		? Number.NaN
		: Date.parse(
				`${groups["date"]}T${groups["hours"]}:${groups["minutes"]}:${groups["seconds"]}.${groups["millis"]}Z`,
			);
};

export const factsOf = ({ library, text }: { readonly library: Library; readonly text: string }) => {
	const scan: Scan = {
		byKey: new Map(Arr.map(library.guides, (guide) => [keyOf(guide), guide])),
		guideByMarker: library.guideByMarker,
		seen: new Map(),
		pending: new Map(),
		read: new Set(),
		edited: new Set(),
		events: new Set(),
		delegateCalls: [],
		header: { started: "", cwd: "" },
		offer: Option.none(),
		turns: 0,
	};

	for (const entry of parseSessionEntries(text)) {
		step(scan, entry);
	}

	return scan.turns === 0 ? Option.none<SessionFacts>() : Option.some(factsFrom(scan));
};
