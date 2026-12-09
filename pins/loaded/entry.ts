import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { SessionManager, type SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";

import { agyBaseModel, agyRootProvider } from "#src/client/agy/index.ts";
import { contextLabelOf, guidesOf, indexOf, labelKey, loaded, loadedFrom } from "#src/features/loaded/index.ts";
import { labelText } from "#src/features/loaded/label.ts";

const tmp = process.env["TMPDIR"] ?? "";
const agent = process.env["PI_CODING_AGENT_DIR"] ?? "";
const socketPath = `${tmp}/hc.sock`;

process.env["HC_TERMINAL_SOCKET"] = socketPath;
process.env["HC_TERMINAL_ID"] = "t9";

const lines = (name: string) =>
	Array.from({ length: 10 }, (_, line) => `Line ${String(line)} of the ${name} file, long enough to mark it.`);

const skillPath = `${agent}/skills/tdd/SKILL.md`;
const skill = `---\nname: tdd\n---\n\n# TDD\n\n${lines("tdd").join("\n")}\n`;
const principle = `# Lever\n\n${lines("lever").join("\n")}\n`;
const playbook = `---\nwhen: Fixing a bug.\n---\n\n# Bug fix\n\n${lines("bug-fix").join("\n")}\n`;

mkdirSync(`${agent}/skills/tdd`, { recursive: true });
mkdirSync(`${agent}/principles`, { recursive: true });
mkdirSync(`${agent}/playbooks`, { recursive: true });
writeFileSync(skillPath, skill);
writeFileSync(`${agent}/principles/build-the-lever.md`, principle);
writeFileSync(`${agent}/playbooks/bug-fix.md`, playbook);

const commands: ReadonlyArray<SlashCommandInfo> = [
	{
		name: "skill:tdd",
		source: "skill",
		sourceInfo: { path: skillPath, source: "local", scope: "user", origin: "top-level" },
	},
];

const out: Array<string> = ["# socket requests"];

const hc = Bun.listen({
	unix: socketPath,
	socket: {
		data: (socket, chunk) => {
			out.push(chunk.toString().trimEnd());
			socket.write('{"result":{"address":"t9"}}\n');
		},
	},
});

const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();

loaded({
	on: (name, handler) => {
		handlers.set(name, handler);
	},
	getCommands: () => [...commands],
});

interface Model {
	readonly provider: string;
	readonly id: string;
}

const onClaude: Model = { provider: "anthropic", id: "claude-opus-4-5" };
const onAgy: Model = { provider: agyRootProvider, id: agyBaseModel };
const session = SessionManager.inMemory("/work");
const asked = session.appendMessage({ role: "user", content: "fix the bug", timestamp: 0 });
const ctx: { sessionManager: SessionManager; model: Model } = { sessionManager: session, model: onClaude };

type Step =
	| { readonly kind: "event"; readonly event: string }
	| { readonly kind: "read" }
	| { readonly kind: "backToQuestion" }
	| { readonly kind: "switchTo"; readonly model: Model };

const event = (name: string): Step => ({ kind: "event", event: name });
const switchTo = (model: Model): Step => ({ kind: "switchTo", model });

const steps: ReadonlyArray<Step> = [
	event("session_start"),
	event("turn_end"),
	{ kind: "read" },
	event("turn_end"),
	event("turn_end"),
	event("agent_end"),
	{ kind: "backToQuestion" },
	event("session_tree"),
	{ kind: "read" },
	event("session_compact"),
	switchTo(onAgy),
	event("turn_end"),
	event("agent_end"),
	switchTo(onClaude),
	event("turn_end"),
	event("session_shutdown"),
];

const runStep = async (step: Step) => {
	switch (step.kind) {
		case "event": {
			out.push(`> ${step.event}`);
			await handlers.get(step.event)?.({ type: step.event }, ctx);
			break;
		}
		case "read": {
			out.push("> read tdd");
			session.appendMessage({
				role: "toolResult",
				toolCallId: "call",
				toolName: "read",
				content: [{ type: "text", text: readFileSync(skillPath, "utf8") }],
				isError: false,
				timestamp: 0,
			});
			break;
		}
		case "backToQuestion": {
			out.push("> branch back to the question");
			session.branch(asked);
			break;
		}
		case "switchTo": {
			out.push(`> model ${step.model.provider}/${step.model.id}`);
			ctx.model = step.model;
			break;
		}
		default: {
			const exhaustive: never = step;

			return exhaustive;
		}
	}
};

for (const step of steps) {
	await runStep(step);
}

hc.stop(true);

const index = indexOf(
	guidesOf([
		{ kind: "skill", name: "tdd", path: "/skills/tdd/SKILL.md", text: skill },
		{ kind: "principle", name: "build-the-lever", path: "/principles/build-the-lever.md", text: principle },
		{ kind: "playbook", name: "bug-fix", path: "/playbooks/bug-fix.md", text: playbook },
	]),
);

const label = contextLabelOf({
	index,
	loaded: loadedFrom({
		index,
		seen: [
			{ text: `<skill name="tdd">\n${skill}\n</skill>`, by: "person" },
			{ text: lines("lever").slice(0, 4).join("\n"), by: "agent" },
		],
	}),
});

out.push("# in-process label", `key ${labelKey}`, JSON.stringify(label), await Effect.runPromise(labelText(label)));

console.log(out.join("\n"));
process.exit(0);
