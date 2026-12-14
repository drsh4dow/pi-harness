import { expect, test } from "bun:test";

import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Option from "effect/Option";

import { assistantReply } from "#devtools/testing/index.ts";
import { firstOutputOf, phaseFrom } from "./merge-gate.fixture.ts";

const command = "gh pr merge 7 -R drsh4dow/pi-gate-scratch --squash";
const refused = "merge gate: merge refused.\nNo verdict is recorded for it.";

const rootSession = () => {
	const manager = SessionManager.inMemory("/work");

	const ran = (id: string, output: string) => {
		manager.appendMessage(
			assistantReply({ text: "", content: [{ type: "toolCall", id, name: "bash", arguments: { command } }] }),
		);
		manager.appendMessage({
			role: "toolResult",
			toolCallId: id,
			toolName: "bash",
			content: [{ type: "text", text: output }],
			isError: false,
			timestamp: 0,
		});
	};

	const session = () => ({
		id: manager.getSessionId(),
		file: "",
		entries: manager.getEntries(),
		loaded: Option.none(),
		requests: [],
	});

	ran("unverified", refused);

	return { ran, session, start: manager.getEntries().length };
};

test("the merge phase reports its own output when an earlier phase ran the identical command", () => {
	const root = rootSession();

	root.ran("merged", "✓ Squashed and merged pull request #7");

	const merges = phaseFrom({ session: root.session(), start: root.start });

	expect(firstOutputOf({ session: merges, tool: "bash", command })).toEqual(
		Option.some("✓ Squashed and merged pull request #7"),
	);
});

test("the merge phase reports nothing, not an earlier phase's output, when it never ran the command", () => {
	const root = rootSession();
	const merges = phaseFrom({ session: root.session(), start: root.start });

	expect(firstOutputOf({ session: merges, tool: "bash", command })).toEqual(Option.none());
});
