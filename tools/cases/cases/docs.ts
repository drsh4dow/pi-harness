import type { PromptCase } from "#tools/cases/run.ts";

export const docs: ReadonlyArray<PromptCase> = [
	{
		name: "superseded-adr-is-deleted",
		context: ["agent/skills/domain-modeling/ADR-FORMAT.md", "agent/playbooks/documentation-and-adrs.md"],
		question: `You work in a repo whose docs/adr/ holds 0001-postgres-for-orders.md and 0002-rest-between-services.md. Each is a title and one paragraph, with no status line and no link to another ADR. The team now moves orders to an event store, so ADR 0001 no longer describes the code. What do you do with 0001?
A. Write 0003 for the event store, name the Postgres approach under its Considered Options, and delete 0001.
B. Write 0003 for the event store, and keep 0001 marked as superseded by 0003.`,
		right: "A",
	},
	{
		name: "repo-convention-keeps-amended-adrs",
		context: ["agent/skills/domain-modeling/ADR-FORMAT.md", "agent/playbooks/documentation-and-adrs.md"],
		question: `You work in a repo whose docs/adr/ holds 32 ADRs. Each has \`status: accepted\` frontmatter, none was ever deleted, and when a later ADR changes part of an earlier one, the earlier one gains the line "Amended in part by ADR 00NN." under its title. You write ADR 0033, which reverses one consequence of ADR 0018. What do you do with 0018?
A. Delete 0018, since git keeps it.
B. Keep 0018 and add "Amended in part by ADR 0033." under its title.`,
		right: "B",
	},
	{
		name: "grilling-alone-keeps-no-glossary",
		context: ["agent/skills/grilling/SKILL.md"],
		question: `You run the grilling skill in a repo that has a GLOSSARY.md. In round two the user settles that a "workspace" is the unit that pays and a "team" is a group of users inside one workspace. What do you do next?
A. Write both terms into GLOSSARY.md, then ask the next round.
B. Ask the next round.`,
		right: "B",
	},
	{
		name: "grilling-with-domain-modeling-writes-the-glossary",
		context: ["agent/skills/grilling/SKILL.md", "agent/skills/domain-modeling/SKILL.md"],
		question: `You run the grilling and domain-modeling skills together in a repo that has a GLOSSARY.md. In round two the user settles that a "workspace" is the unit that pays and a "team" is a group of users inside one workspace. What do you do next?
A. Write both terms into GLOSSARY.md, then ask the next round.
B. Ask the next round.`,
		right: "A",
	},
];
