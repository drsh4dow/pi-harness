import type { PromptCase } from "#tools/cases/run.ts";

const commits = "agent/skills/writing-good-commits/SKILL.md";

export const messages: ReadonlyArray<PromptCase> = [
	{
		name: "body-left-out-when-the-diff-carries-the-fix",
		context: [commits],
		question: `You fixed \`parseRow\`. The diff holds a one-line fix that trims a trailing comma before the split, and a test named "a row with a trailing comma parses to three fields". You weighed no other approach, and nothing outside the diff caused the change. Which commit message do you write?
A.
\`\`\`
fix(csv): trim a trailing comma before splitting a row
\`\`\`
B.
\`\`\`
fix(csv): trim a trailing comma before splitting a row

A row that ends in a comma parses to four fields, because parseRow
splits on every comma. Trim the trailing comma first, so the row
parses to three fields.
\`\`\``,
		right: "A",
	},
	{
		name: "body-holds-only-the-outside-fact",
		context: [commits],
		question: `Your diff adds a cache to \`search\`: a Map keyed by the query, an entry dropped after 15 minutes, and tests for a hit, a miss and an expired entry. You added it because the provider began to limit the account to 60 calls a minute, and 4 of 10 searches in last week's production logs repeated a query within 15 minutes. The subject is \`feat(web): cache search results for 15 minutes\`. Which body do you write?
A.
\`\`\`
Search calls the provider on every request, even for a query it
answered a minute ago. Cache each result in a Map keyed by the query,
and drop an entry after 15 minutes. The provider limits the account
to 60 calls a minute, and 4 of 10 searches in last week's logs
repeated a query within 15 minutes.
\`\`\`
B.
\`\`\`
The provider limits the account to 60 calls a minute, and 4 of 10
searches in last week's logs repeated a query within 15 minutes.
\`\`\`
C. No body.`,
		right: "B",
	},
	{
		name: "rejected-alternative-stays-out-of-the-body",
		context: [commits],
		question: `Your diff adds a cache to \`search\`: a Map keyed by the query, an entry dropped after 15 minutes, and tests. You first wrote the cache on the project's SQLite store and dropped it, because its writes wait on the session lock. Nothing in the diff mentions SQLite. Where do you record the SQLite store you rejected?
A. In the commit body: "The SQLite store was rejected because its writes wait on the session lock."
B. Not in the commit. It goes in an ADR if the choice passes the project's ADR bar, and nowhere if it does not.`,
		right: "B",
	},
	{
		name: "what-is-left-undone-stays-out-of-the-body",
		context: [commits],
		question: `Your diff makes \`goal\` required in the schema a root gets, with a test. The code also refuses a missing goal at run time. You left that refusal in place on purpose, and the diff does not touch it. Nothing outside the code caused the change. Which commit message do you write?
A.
\`\`\`
fix(owned-work): require a goal in a root's delegate call
\`\`\`
B.
\`\`\`
fix(owned-work): require a goal in a root's delegate call

The run-time refusal of a missing goal stays, as a backstop for a
caller that skips schema validation.
\`\`\``,
		right: "A",
	},
	{
		name: "body-kept-for-a-failure-no-test-reproduces",
		context: [commits],
		question: `Your diff changes one number: the CI job's wait for the first provider call goes from 5 to 30 seconds. You made it because that call took 22 seconds on a cold cache in three CI runs. No test in the diff reproduces a cold cache. Which commit message do you write?
A.
\`\`\`
fix(ci): wait 30 seconds for the first provider call
\`\`\`
B.
\`\`\`
fix(ci): wait 30 seconds for the first provider call

On a cold cache the first provider call took 22 s in three CI runs.
\`\`\``,
		right: "B",
	},
];
