import { expect, test } from "bun:test";

import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { assistantReply, run, scratchFolder } from "#devtools/testing/index.ts";
import { Receipt, agyLogOf, agyProvider, offerReceiptPath } from "#src/client/agy/index.ts";
import { agentFileText } from "#src/client/pi/index.ts";
import { listedIn } from "#src/primitives/guides.ts";
import { sessionFacts, todayGuides } from "./client.ts";
import { keyOf, libraryOf } from "./guides.ts";

test("the usage inventory includes the canonical guides and both prototypes", () =>
	run(
		Effect.gen(function* () {
			const files = yield* todayGuides;
			const keys = Arr.map(files, keyOf);
			const system = yield* agentFileText(`${import.meta.dirname}/../../agent/SYSTEM.md`);
			const listed = listedIn(system);

			expect(Arr.filter(files, ({ kind }) => kind === "skill")).toHaveLength(53);
			expect(Arr.filter(files, ({ kind }) => kind === "principle")).toHaveLength(24);
			expect(Arr.filter(files, ({ kind }) => kind === "playbook")).toHaveLength(22);
			expect(Arr.filter(keys, (key) => Str.startsWith("principle:")(key) && !listed.has(key))).toEqual([]);
			expect(keys).toContain("skill:prototype");
			expect(keys).toContain("playbook:prototype");
		}),
	));

const scratch = scratchFolder("usage");
const library = libraryOf({ today: [], past: [] });
const encode = Schema.encodeEffect(Schema.fromJsonString(Receipt));

const receiptOf = (session: SessionManager, role: Receipt["role"]): Receipt => ({
	version: 1,
	launchId: "a8b67e82-51a1-4fdc-ab74-73f7b5de8ad2",
	piSessionId: session.getSessionId(),
	startedAt: session.getHeader()?.timestamp ?? "",
	role,
	keys: [`skill:${role}`, "principle:prove-it-works", "playbook:prototype"],
});

const writeReceipt = Effect.fn("writeReceipt")(function* (session: SessionManager, role: Receipt["role"]) {
	const fs = yield* FileSystem.FileSystem;
	const receipt = receiptOf(session, role);
	const log = agyLogOf({ dir: session.getSessionDir(), id: session.getSessionId() });

	const text = yield* encode(receipt);

	yield* fs.writeFileString(offerReceiptPath(log, receipt.launchId), text, { mode: 0o600 });
});

const turn = (session: SessionManager) => {
	session.appendMessage({
		role: "system",
		timestamp: 0,
		content: "",
		sections: {
			preamble: "You are a coding agent operating inside a custom harness.\n<!-- pi-routing:v1 -->",
			skills: "<available_skills>\n- wrapper: ignore\n</available_skills>",
		},
	});
	session.appendMessage(assistantReply({ text: "done", provider: agyProvider }));
};

test("saved Pi root and delegate sessions join their own ACP receipts despite zero token usage", () =>
	run(
		Effect.gen(function* () {
			const sessions = `${scratch}/saved`;
			const root = SessionManager.create("/work", sessions);
			const worker = SessionManager.create("/work", `${sessions}/delegates`);

			turn(root);
			turn(worker);
			yield* writeReceipt(root, "root");
			yield* writeReceipt(worker, "worker");

			const facts = yield* sessionFacts({ sessions, since: 0, until: Infinity }, library);

			expect(facts).toHaveLength(2);

			for (const role of ["root", "worker"] as const) {
				const matching = Arr.findFirst(facts, (session) => session.role === role);

				expect(Option.getOrThrow(matching).listed).toEqual(new Set(receiptOf(root, role).keys));
			}
		}),
	));

test("mismatched launch IDs, foreign sessions, future receipts and corrupt files cannot verify offers", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const sessions = `${scratch}/unverified`;
			const root = SessionManager.create("/work", sessions);

			turn(root);

			const receipt = receiptOf(root, "root");
			const log = agyLogOf({ dir: sessions, id: root.getSessionId() });

			const wrong = yield* encode(receipt);
			const foreign = yield* encode({ ...receipt, launchId: "foreign", piSessionId: "other" });
			const future = yield* encode({ ...receipt, launchId: "future", startedAt: "2100-01-01T00:00:00.000Z" });

			yield* fs.writeFileString(offerReceiptPath(log, "wrong"), wrong);
			yield* fs.writeFileString(offerReceiptPath(log, "foreign"), foreign);
			yield* fs.writeFileString(offerReceiptPath(log, "future"), future);
			yield* fs.writeFileString(offerReceiptPath(log, "bad"), "{");

			const facts = yield* sessionFacts({ sessions, since: 0, until: Infinity }, library);

			expect(facts[0]).toMatchObject({ role: "root", listed: "unknown" });
		}),
	));
