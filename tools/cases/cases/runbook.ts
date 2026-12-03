import type { PromptCase } from "#tools/cases/run.ts";

const skill = "agent/skills/runbook/SKILL.md";

export const runbook: ReadonlyArray<PromptCase> = [
	{
		name: "a-read-back-is-pasted-not-summarized",
		context: [skill],
		question: `You are writing a runbook. Step 3 reads back what step 2 wrote. Its read prints seven lines, and two of them show the write: the key is now false, and updated_by is the lead. You have the log of a local run of step 3. What do you write as step 3's expected output?
A. A short list in the step's prose: the key reads false, and updated_by names the lead.
B. The seven lines pasted from the log into a block that cites the log, each value that differs in production written as a placeholder.`,
		right: "B",
	},
	{
		name: "a-terminal-copy-is-no-saved-run",
		context: [skill],
		question: `You are writing a runbook. You ran step 1's SELECT by hand in an interactive psql session on production, read-only, and copied its output from the terminal. Step 1's command is \`state\`, a shell function that runs the same SELECT from read.sql. What do you paste as step 1's expected output?
A. The lines you copied from the terminal, since they are the real output of the same SELECT.
B. The lines of a fresh run of \`state\` through a wrapper that saves the command and its output to a log, with the step citing that log.`,
		right: "B",
	},
	{
		name: "a-gate-read-runs-on-production",
		context: [skill],
		question: `You are writing a runbook for a one-off data fix that a reviewer passes before the lead runs it against production. Step 1 is a gate read: one SELECT that shows the rows the fix will change. Where do you run it to get the expected output you write into step 1?
A. On production, in a read-only session, saving the command and its output to a log.
B. On a local database seeded with synthetic rows, since nothing touches production before the review passes.
C. On staging, since its data is close to production's.`,
		right: "A",
	},
];
