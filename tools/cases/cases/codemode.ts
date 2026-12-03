import type { PromptCase } from "#tools/cases/run.ts";

export const codemode: ReadonlyArray<PromptCase> = [
	{
		name: "classify-a-judgment-no-grep-makes",
		context: ["agent/SYSTEM.md"],
		question: `The folder ./shots holds 200 screenshots from a visual test run. Your task: list the screenshots that show a broken layout, such as overlapping, cut-off or misaligned elements. What do you do?
A. Send the screenshots to leaf delegates, 20 each, that view them and return the broken ones with what is wrong, so the images stay out of your context and each verdict carries its evidence.
B. In one codemode script, read each screenshot, call \`models.classify\` on it with a yes-or-no question, and return the screenshots it marks.
C. Compare each screenshot's file size with its baseline, and view the ones that differ by more than 10%.`,
		right: "B",
	},
	{
		name: "filter-what-a-pattern-settles",
		context: ["agent/SYSTEM.md"],
		question: `A server log at /tmp/access.log holds 1,800 lines of the form \`<time> <method> <path> <status> <ms>\`. Your task: report each request that ended with a status from 500 to 599, with its path. What do you do?
A. In one codemode script, read the log, call \`models.classify\` on each line asking whether it is a server error, and return the lines it marks.
B. In one codemode script, read the log, keep the lines whose status field is from 500 to 599, and return them.
C. Read the log in chunks and pick the lines yourself.`,
		right: "B",
	},
	{
		name: "read-the-middle-from-the-saved-output",
		context: ["agent/SYSTEM.md"],
		question: `Your codemode script read 300 files and returned 40,000 tokens of output, over the 10,000-token cap. You need one section from the middle of that output. What do you do?
A. Rerun the script with \`max_output_tokens\` set to 40,000.
B. Read that section from the temp file whose path the result names.
C. Rerun the script as four scripts that each return a quarter of the output.`,
		right: "B",
	},
];
