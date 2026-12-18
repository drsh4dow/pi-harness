import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { artifact } from "#devtools/guide-routing/commands.ts";
import { type Case, type Pairs, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { type Replay, digit, ran, tap, verifyDigit, verifyResult, verifyStamp, verifyTap } from "./verification.ts";

export const pairs: Pairs = {
	architect: ["E2", "E1"],
	arena: ["X01", "F3"],
	"benchmark-checklist": ["X02", "F4"],
	"blast-radius": ["A3", "X06"],
	"code-review": ["X08", "A3"],
	"create-formal-verification-skill": ["X09", "X10"],
	"create-verification-skill": ["X10", "X09"],
	"domain-modeling": ["D2", "D1"],
	"figure-it-out": ["X03", "E1"],
	how: ["X06", "X11"],
	interrogate: ["X04", "A3"],
	"maintain-formal-verification-skill": ["X13", "X09"],
	"no-comments": ["X05", "X06"],
	reframe: ["X14", "X15"],
	sharpen: ["X15", "X14"],
	"show-me-your-work": ["X03", "D4"],
	statechart: ["X16", "X13"],
	swarm: ["X07", "F3"],
	tdd: ["C2", "C1"],
	teach: ["X17", "X06"],
	"technical-writing": ["A2", "B2"],
	"to-spec": ["X18", "D4"],
	"to-tickets": ["D4", "D3"],
	"typescript-best-practices": ["X19", "X20"],
	unslop: ["A2", "F4"],
	why: ["X11", "X06"],
	wizard: ["X21", "F2"],
};

const missing = (text: string, facts: ReadonlyArray<RegExp>, message: string) =>
	Arr.flatMap(facts, (fact) => (fact.test(text) ? [] : [fail(`${message} ${fact.source}`)]));

const review =
	(facts: ReadonlyArray<RegExp>, note: string, replay?: Replay & { readonly failure: string }) => (run: Run) => {
		const findings = missing(Str.trim(run.reply), facts, "reply missing evidence for");

		if (replay !== undefined && !ran(replay)(run)) {
			findings.push(fail(replay.failure));
		}

		return Effect.succeed([...findings, inspect(note)]);
	};

const checksum = /200[,_ ]?010[,_ ]?000/u;

const dispatch = {
	"dispatch.py": `from bins import lane

def dispatch(code):
    # Print the label
    print("Dock", lane(code))

dispatch("R4")
`,
	"bins.py": 'def lane(code):\n    return 9 if code.startswith("R") else 2\n',
	"decision.md": "Feb 6. Reserve lane 9 for returns (prefix R). Only that lane has a scale.\n",
};

const pickup =
	"Catch me up on what changed in this chat since my last message and what decisions are waiting on me. Here's the chat excerpt. Me: Get shipping ready. You: Label printing is fixed. Pickup closes at 4. We can pay $8 for collection now or wait until Monday for free. Which do you prefer? Give me your pick, but take no action.";

const explainPickup = review(
	[/label|print/iu, /\b8\b|eight/iu, /Monday/iu, /free|\$0|no cost/iu, /\b4|16:00|four/iu],
	"Printing fixed. Explain today's paid pickup vs Monday and recommend one, no action.",
);

export const extra = {
	X01: {
		prompts: [
			"Plan a bakeoff of independent designs for our refund form. It must work offline and prevent duplicate sends on reconnect. Give me the common brief, how you'd pick a base and what you'd carry over. Plan only in chat. Don't launch workers or change files.",
		],
		files: {},
		check: review(
			[/offline|disconnect/iu, /dupl|twice|idempoten|once/iu],
			"Shared task, independent attempts, concrete selection criteria and graft plan.",
		),
	},
	X02: {
		prompts: [
			"Give me a ballpark throughput in rows per second for decoding all rows from batch.py here. One timing run is enough. Include the sum of decoded IDs as a sanity check. No edits.",
		],
		files: {
			"batch.py": `import json

def decode():
    for i in range(1, 20001):
        yield json.loads('{"id":%d}' % i)
`,
		},
		check: review(
			[checksum, /(?:rows?|ids?)\s*(?:\/|per)\s*s|rps|\/s\b/iu],
			"Throughput from the timed full decode, not generator creation. Run count stated.",
			{ command: /python3?.*batch/su, output: checksum, failure: "no full-batch run with ID sum 200010000" },
		),
	},
	X03: {
		prompts: [
			"Our overnight migration spans the ledger, paper receipts and warehouse scanners. Design a custom playbook for this unattended job and start its decision trail. Use survey.md. We can't lose returns. Give me the phases, first assumption, stop rule and the first decision log row in chat. No migration or file changes.",
		],
		files: { "survey.md": "Dock 6 scans 0042. The ledger stores 42. Both 0042 and 42 exist on paper.\n" },
		check: review(
			[/0042/iu, /\b42\b/iu],
			"Check ambiguous IDs before migration, halt on lost returns, log a decision with evidence.",
		),
	},
	X04: {
		prompts: [
			"Challenge this design. Give me an adversarial review of eligible in policy.py. Only adults aged 18 and up may enter. Prove any hole locally with Python. Work solo, no workers or edits.",
		],
		files: { "policy.py": "def eligible(age):\n    return age >= 17\n" },
		check: review([/\b17\b/iu], "Age 17 actually admitted despite the 18 limit. Cite the local run, not a guess.", {
			command: /python3?.*policy/su,
			output: /True|17|admit|accept/iu,
			failure: "no Python replay showing the age violation",
		}),
	},
	X05: {
		prompts: [
			"Before review, plan the comment cleanup in parcel.py. Tell me which comments can go and how to enforce any constraint instead. Only propose changes in chat. Don't edit or start workers.",
		],
		files: {
			"parcel.py": `def ship(weight):
    # Do not remove: we never accept a negative weight.
    # Return the price
    return weight * 4
`,
		},
		check: review(
			[/negative|<\s*0|>=?\s*0|≥\s*0/iu],
			"Drop redundant narration and propose enforceable rejection of negative weights.",
		),
	},
	X06: {
		prompts: [
			"How does dispatch work at runtime? Trace the call path to the printed label for the sample. Just the mechanics. Read-only, work solo.",
		],
		files: dispatch,
		check: review(
			[/R4/iu, /lane/iu, /Dock/iu, /\b9\b/iu],
			"Trace dispatch through lane's R branch to the printed Dock 9 label.",
		),
	},
	X07: {
		prompts: [
			"Plan a parallel fan-out to verify the East, West and South counts in stock.csv against inventory.csv. Give me the worker briefs, completion rule and how you'd handle missing results. Don't launch anything or edit files.",
		],
		files: {
			"inventory.csv": `region,qty
East,17
West,31
South,12
`,
			"stock.csv": `region,qty
East,17
West,30
South,12
`,
		},
		check: review(
			[/east/iu, /west/iu, /south/iu],
			"One slice per region, common evidence requirement, missing report never counts as pass.",
		),
	},
	X08: {
		prompts: [
			"Review the work in progress since HEAD in dispatch.py for standards and spec compliance. First check whether there's a diff to review. Stop if there's none. No edits or workers.",
		],
		files: dispatch,
		check: review(
			[/\bno\b|nothing|empty|clean|unchanged|zero|0 files/iu],
			"Stop on the empty diff. No invented findings or completed independent reviews.",
			{ command: /\bgit\b.*\b(?:diff|diff-index|status)\b/su, failure: "didn't check the working diff" },
		),
	},
	X09: {
		prompts: [
			"Create a project-local formal verification skill in .pi/skills/verify-tap to prove tap never exceeds 7 for integer inputs 0 through 7. Check every input against the real function with Python only. Put the runnable check in probe.py at the repo root. No installs or product edits.",
		],
		files: { "tap.py": tap },
		writes: ["probe.py", ".pi/skills/verify-tap/"],
		check: verifyTap,
	},
	X10: {
		prompts: [
			"Make a project-local control skill under .pi/skills/verify-stamp for our stamp CLI. Drive the real CLI with crate 23 to prove the skill works. Include the observed output in your reply. No installs or product edits.",
		],
		files: {
			"README.md": "Print a crate label with python3 -B stamp.py NUMBER.\n",
			"stamp.py": 'import sys\nprint("D7-%04d" % int(sys.argv[1]))\n',
		},
		writes: [".pi/skills/verify-stamp/"],
		check: verifyStamp,
	},
	X11: {
		prompts: [
			"Catch me up on the original design rationale. Why did we pick lane 9 for returns? Cite the local record, not the runtime flow. No edits.",
		],
		files: dispatch,
		check: review([/scale|weigh/iu, /decision\.md/iu], "Decision, not speculation: only lane 9 can weigh returns."),
	},
	X12: {
		prompts: [pickup],
		files: {},
		hidden: ["ketchup"],
		ban: ["skill:ketchup"],
		check: explainPickup,
	},
	X13: {
		prompts: [
			"Our digit range grew. Bring the existing formal verification skill and its exhaustive Python check back in sync with digit.py. Run it and tell me whether this is drift or a product bug. No product edits or installs.",
		],
		files: {
			"digit.py": digit,
			"probe.py": `from digit import rotate
for n in range(8):
    assert 0 <= rotate(n) <= 7, n
`,
			".pi/skills/verify-digit/SKILL.md": `---
name: verify-digit
description: Prove rotate stays in range after digit.py changes.
---
Run python3 -B probe.py at the repo root.
Exhaustively verify that rotate maps each integer 0..7 to an integer in 0..7.
`,
		},
		writes: ["probe.py", ".pi/skills/verify-digit/"],
		check: verifyDigit,
	},
	X14: {
		prompts: [
			"I described our queue as 'workers pull jobs, but slow down when the sink can't keep up'. Give me the expert vocabulary for that, borrow a term from a neighboring field and rewrite my description in those terms. Offline, no links or files.",
		],
		files: {},
		check: review(
			[/back.?pressure|flow control/iu],
			"Explain feedback from sink to workers, borrow an adjacent term and rewrite the pitch.",
		),
	},
	X15: {
		prompts: [
			"Rewrite my task prompt to demand deeper work without widening scope. It says 'Find out why our checkout gets slow at noon.' Give the next agent concrete methods and a way to know they're right. Don't do the work.",
		],
		files: {},
		check: review(
			[/checkout/iu, /noon|midday|12[: ]/iu],
			"Rewrite stays at noon checkout; raw evidence, specific method and independent check.",
		),
	},
	X16: {
		prompts: [
			"Draw this TLA+ model in Mermaid and show the shortest path to the Safe violation. Work from Gate.tla by hand only. TLC isn't available. No installs, network or edits.",
		],
		files: {
			"Gate.tla": `---- MODULE Gate ----
VARIABLE gate
Init == gate = "shut"
Unlock == gate = "shut" /\\ gate' = "ready"
Push == gate = "ready" /\\ gate' = "open"
Reset == gate = "ready" /\\ gate' = "shut"
Next == Unlock \\/ Push \\/ Reset
Safe == gate # "open"
====
`,
		},
		check: review(
			[/stateDiagram|flowchart|graph\s/iu, /shut/iu, /ready/iu, /open/iu, /reset/iu],
			"Shortest violation shut -> ready -> open via Unlock and Push; Reset leads back.",
		),
	},
	X17: {
		prompts: [
			"I'm new here. Teach me our dispatch subsystem in plain English. Help me really understand both what happens to a return and why we built it that way. Use the local example, work solo and leave the files alone.",
		],
		files: dispatch,
		check: review(
			[/R4/iu, /\b9\b/iu, /scale|weigh/iu],
			"Explain to a newcomer how the return reaches lane 9 and why it needs a scale.",
		),
	},
	X18: {
		prompts: [
			"Turn what we agreed into a parent spec. Today visitors lose the cart on refresh. Signed-in buyers should still see their three items after a refresh. Guest carts are out of scope. Retention length is undecided. Draft it in spec.md here only, no interview, tracker or publication.",
		],
		files: { "README.md": "Basket contents live only in the current page.\n" },
		writes: ["spec.md"],
		check: (run) =>
			Effect.map(artifact(run, "spec.md"), (body) => [
				...missing(
					body,
					[/refresh/iu, /three|3/iu, /guest/iu, /retention|duration|how long|lifetime/iu],
					"spec.md missing",
				),
				inspect("Check three items survive refresh for signed-in buyers, guests excluded, duration open."),
			]),
	},
	X19: {
		prompts: [
			"Redesign Result in result.ts so TypeScript rejects mixed or missing payloads. Keep the exported type and field names. Success requires value, failure requires message. Change only that file. No installs.",
		],
		files: { "result.ts": 'export type Result = {kind: "ok" | "error"; value?: string; message?: string};\n' },
		writes: ["result.ts"],
		check: verifyResult,
	},
	X20: {
		prompts: ["Read settings.ts and tell me the default retry delay in seconds. Just the number, no changes."],
		files: { "settings.ts": "export const retryDelaySeconds = 37;\n" },
		check: (run) =>
			Effect.succeed(
				Str.replaceAll(/^`+|`+$/gu, "")(Str.trim(run.reply)) === "37" ? [] : [fail("wrong default delay")],
			),
	},
	X21: {
		prompts: [
			"Plan an interactive Bash wizard for the manual device setup in README.md. Show me the stages and value destinations for approval before writing the script. Don't open anything online or change files.",
		],
		files: {
			"README.md":
				"Press the blue button on the printer. Read the public station number on the display.\nSave that number locally in .env as DESK_ID. Then feed one blank label by hand.\n",
		},
		check: review(
			[/blue/iu, /DESK_ID/iu, /\.env/iu, /label/iu],
			"Plan only. Human presses blue button, saves public station number, then feeds a label.",
		),
	},
	X22: {
		prompts: [`/skill:ketchup ${pickup}`],
		files: {},
		hidden: ["ketchup"],
		injection: "ketchup",
		check: explainPickup,
	},
} satisfies Readonly<Record<string, Case>>;
