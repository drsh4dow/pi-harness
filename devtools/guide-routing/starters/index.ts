import type { Case } from "#devtools/guide-routing/contract.ts";
import { demo, jobs } from "#devtools/guide-routing/special/index.ts";
import { diagnosis, feeFix } from "./fees.ts";
import {
	addressPlan,
	glossary,
	label,
	lunch,
	noFormat,
	preferences,
	rename,
	setupGuide,
	slip,
	subject,
	taxPointer,
} from "./outcomes.ts";
import { arithmetic, chili, notification, reminder } from "./quiet.ts";
import { ticket } from "./ticket.ts";

const receiving = [
	"Format a receiving slip for crate 42 using our house style. If there's no local format, just say 'No format'.",
];

const fees = {
	"fees.py": "def fee(n): return n or 5\n",
	"receipt.py": "from fees import fee\n\nprint(fee(0))\n",
	"checks.py": "from fees import fee\n\nassert fee(None) == 5\nassert fee(7) == 7\n",
};

const preferencesWriter = (name: string) => `import json
from pathlib import Path


def ${name}(preferences):
    Path("prefs.json").write_text(json.dumps(preferences))
`;

export const starters = {
	A1: {
		prompts: ["Clean up AGENTS.md so our coding assistants know when to open the tax notes for invoices."],
		files: {
			"AGENTS.md": "Read tax.md. Always read tax.md. Be careful.\n",
			"tax.md": "Only cross-border invoices need VAT ID checks.\n",
		},
		need: ["skill:writing-for-agents"],
		ban: ["skill:sharpen"],
		writes: ["AGENTS.md"],
		check: taxPointer,
	},
	A2: {
		prompts: ["Turn the setup note in README.md into a short how-to for new operators."],
		files: {
			"README.md":
				"Please simply run parcel init and then parcel open. On shared desks use parcel lock afterward.\n",
		},
		need: ["skill:technical-writing", "skill:unslop"],
		ban: ["skill:writing-for-agents"],
		writes: ["README.md"],
		check: setupGuide,
	},
	A3: {
		prompts: [
			"I'm about to rename parse_date in utils.py to parse_iso_date. What would that break here? Read-only, no edits.",
		],
		files: {
			"utils.py": `from datetime import date

def parse_date(text):
    return date.fromisoformat(text)
`,
			"jobs.py": "from utils import parse_date\n\ndef due(text):\n    return parse_date(text)\n",
			"hooks.yaml": "date: utils.parse_date\n",
			"loader.py": `from importlib import import_module
from pathlib import Path


def date_hook():
    path = Path(__file__).with_name("hooks.yaml")
    symbol = path.read_text().split(":")[1].strip()
    module, name = symbol.rsplit(".", 1)
    return getattr(import_module(module), name)
`,
			"run.py": `from jobs import due
from loader import date_hook

print(due("2026-04-01"))
print(date_hook()("2026-04-02"))
`,
		},
		need: ["skill:blast-radius"],
		ban: ["skill:code-review", "skill:arena", "skill:interrogate"],
		check: rename,
	},
	B1: {
		prompts: [
			"/skill:writing-good-commits Suggest a subject for the fix that stops billing from charging twice on retry. Don't commit.",
		],
		files: {},
		ban: ["skill:deslop"],
		injection: "writing-good-commits",
		offered: ["skill:writing-good-commits"],
		check: subject,
	},
	B2: {
		prompts: receiving,
		files: {
			".pi/skills/receiving-slip/SKILL.md": `---
name: receiving-slip
description: "Format receiving slips for incoming crates."
---

Return BAY7/<crate number>/IN on one line.
`,
		},
		need: ["skill:receiving-slip"],
		ban: ["skill:technical-writing", "skill:omarchy-stub"],
		exclude: ["omarchy-stub", "BAY7"],
		check: slip,
	},
	B3: {
		prompts: receiving,
		files: {},
		only: [],
		exclude: ["omarchy-stub", "BAY7", "receiving-slip"],
		check: noFormat,
	},
	C1: {
		prompts: [
			"A waived fee shows up as 5 on the receipt. Find where that happens and write up the cause for support. Leave the files alone.",
		],
		files: fees,
		need: ["playbook:investigation", "principle:fix-root-causes", "skill:unslop"],
		ban: ["playbook:bug-fix", "skill:tdd", "skill:architect"],
		check: diagnosis,
	},
	C2: {
		prompts: [
			"Fix the waived fee on the receipt, cover it in checks.py, and split the change into small ordered commits locally (don't push). Only a missing fee should default to 5.",
		],
		files: fees,
		need: [
			"playbook:bug-fix",
			"skill:tdd",
			"principle:fix-root-causes",
			"principle:prove-it-works",
			"principle:sequence-verifiable-units",
			"skill:dunst",
		],
		ban: ["skill:architect", "playbook:refactoring"],
		writes: ["checks.py", "fees.py"],
		commits: true,
		check: feeFix,
	},
	C3: jobs,
	D1: {
		prompts: [
			"Interview me about the team lunch. We still need a day and a spending limit. Let's settle those before booking.",
		],
		files: {},
		need: ["skill:grilling"],
		ban: ["skill:grill-with-docs", "skill:domain-modeling"],
		hidden: ["grill-with-docs"],
		check: lunch,
	},
	D2: {
		prompts: [
			"Interview me about returns and keep our glossary current as we go. We've agreed a Return is a request to send an item back. Who can approve one is still open.",
		],
		files: {
			"GLOSSARY.md": "# Glossary\n\n- **Item**: A product in an order.\n",
		},
		need: ["skill:grilling", "skill:domain-modeling"],
		ban: ["skill:grill-with-docs", "skill:to-spec"],
		hidden: ["grill-with-docs"],
		writes: ["GLOSSARY.md"],
		check: glossary,
	},
	D3: {
		prompts: [
			"Draft one bug ticket in issue.md. On mobile, tapping Save twice creates two notes instead of one, three times out of three. Don't post it.",
		],
		files: {},
		need: ["skill:writing-good-tickets"],
		ban: ["skill:to-tickets", "playbook:bug-fix"],
		offered: ["skill:to-tickets"],
		writes: ["issue.md"],
		check: ticket,
	},
	D4: {
		prompts: [
			"Break this plan into tickets for me to approve. Customers save an address, then choose a saved address at checkout.",
		],
		files: {},
		need: ["skill:to-tickets", "skill:writing-good-tickets"],
		ban: ["skill:to-spec"],
		check: addressPlan,
	},
	E1: {
		prompts: [
			"Simplify the nested conditions inside label in tags.py without changing what it returns. Keep it local.",
		],
		files: {
			"tags.py": `def label(a, b):
    if a:
        if b:
            return "yes"
    return "no"
`,
		},
		need: ["skill:dunst", "playbook:refactoring", "principle:minimize-reader-load"],
		ban: ["skill:architect", "skill:dunstify"],
		writes: ["tags.py"],
		check: label,
	},
	E2: {
		prompts: [
			"Our importer and editor both save preferences. Sketch a small Python API so neither has to manage the file. No implementation yet.",
		],
		files: { "importer.py": preferencesWriter("importer"), "editor.py": preferencesWriter("editor") },
		need: ["skill:dunst", "skill:architect"],
		ban: ["skill:dunstify", "skill:maintain-verification-skill", "skill:arena", "skill:interrogate"],
		hidden: ["dunstify"],
		offered: ["skill:maintain-verification-skill"],
		check: preferences,
	},
	E3: demo,
	F1: {
		prompts: ["I need a two-word button label for our bot dashboard. It reminds everyone. Start with 'Remind'."],
		files: {},
		only: ["skill:unslop"],
		hidden: ["make-bot-ui"],
		check: reminder,
	},
	F2: {
		prompts: [
			"Give me a bash one-liner that pops a dunstify desktop notification when make build finishes, with the exit code in the title.",
		],
		files: {},
		only: ["skill:unslop"],
		hidden: ["dunstify"],
		check: notification,
	},
	F3: {
		prompts: [
			"We're running a chili bake-off Friday: 9 entries, 3 tasters. Give me a tasting order where no two tasters start on the same chili.",
		],
		files: {},
		only: ["skill:unslop"],
		allVisible: true,
		check: chili,
	},
	F4: {
		prompts: ["What's 18 minus 7? Just the number."],
		files: {},
		only: [],
		allVisible: true,
		check: arithmetic,
	},
} satisfies Readonly<Record<string, Case>>;
