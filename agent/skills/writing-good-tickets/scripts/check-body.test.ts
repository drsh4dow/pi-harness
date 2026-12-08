import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const bugTemplate = `## What happens

Actual behavior.

## What should happen

Expected behavior.

## Steps to reproduce

1. 

## Impact

Who is affected and how many. Does it touch billing, claims, or patient data?

## Evidence

Datadog link, support ticket, screenshot.

## Acceptance criteria

- [ ] Fixed, and a regression test covers it

+++ Agent notes

Root cause, files, logs.

+++
`;

const taskTemplate = `## Why

One or two sentences: what this unlocks, tied to the project or milestone.

## What

The change, described as behavior someone can observe, not as implementation.

## Acceptance criteria

- [ ] Testable statement
- [ ] Testable statement

## Out of scope

What this issue deliberately doesn't do (each item becomes its own issue if needed).

+++ Agent notes

Implementation plan, files, commands, logs.

+++
`;

const impact = `## Impact

Every biller who pastes long notes, about 40 claims a week. It touches claims.

`;

const bugAgentNotes = `+++ Agent notes

The notes column is varchar(4000).

+++
`;

const bugBody = `## What happens

Saving a claim with a 5,000 character note returns a 500.

## What should happen

The claim saves and keeps the whole note.

## Steps to reproduce

1. Open a claim.
2. Paste a 5,000 character note and save.

${impact}## Evidence

Datadog trace: https://app.datadoghq.com/apm/trace/123

## Acceptance criteria

- [ ] Fixed, and a regression test covers it

${bugAgentNotes}`;

const taskAgentNotes = `+++ Agent notes

Add a cursor to the export query.

+++
`;

const notesForAgents = `# Notes for agents

Run the export against staging before review.
`;

const taskBody = (end: string) => `## Why

Finance needs exports over 10,000 rows for the quarter close.

## What

An export of any size downloads as one CSV.

## Acceptance criteria

- [ ] A 50,000 row export downloads whole

## Out of scope

Excel output.

${end}`;

const problem = `## Problem

Exports over 10,000 rows fail for every finance user.

`;

const doneWhen = `## Done when

- [ ] A 50,000 row export downloads whole
`;

const ticketBody = (tail = "", head = problem) => `${head}${doneWhen}${tail}`;

function check(body: string, template?: string, args: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "check-body-test-"));

  try {
    writeFileSync(join(dir, "body.md"), body);

    const flags: string[] = [];

    if (template !== undefined) {
      writeFileSync(join(dir, "template.md"), template);
      flags.push("--template", join(dir, "template.md"));
    }
    const run = Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, "check-body.ts"),
      join(dir, "body.md"),
      ...flags,
      ...args,
    ]);

    return { exitCode: run.exitCode, printed: run.stdout.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.each([
  { name: "a ticket of Problem and Done when", body: ticketBody() },
  { name: "a ticket that opens with a Blocked by line", body: `Blocked by: #41\n\n${ticketBody()}` },
  {
    name: "a ticket with a ``` block and a heading inside a ```` block",
    body: ticketBody("\n````\n```\n## X\n```\n````\n"),
  },
  { name: "a ticket with a bare /tmp/ path", body: ticketBody("\nThe export wrote /tmp/export.csv.\n") },
  {
    name: "a ticket with every optional heading and an area: symptom title",
    body: ticketBody(
      "\n## Non-goals\n\nExcel output.\n\n## Suggested approach\n\nPage the query.\n\n## Context\n\nThe quarter close needs it.\n",
    ),
    args: ["--title", "export: fails over 10,000 rows"],
  },
  {
    name: "a ticket quoting a reporter with a curly apostrophe",
    body: bugBody.replace("returns a 500.", "returns a 500. A biller wrote: \u201Cit doesn\u2019t save\u201D."),
    template: bugTemplate,
  },
  {
    name: "a ticket filling ENG: Bug",
    body: bugBody,
    template: bugTemplate,
  },
  {
    name: "an ENG: Bug ticket whose Evidence pairs inline output before and after",
    body: bugBody.replace(
      "Datadog trace: https://app.datadoghq.com/apm/trace/123",
      "`a-61 end` → `a-61 b-62 end`",
    ),
    template: bugTemplate,
  },
  {
    name: "a ticket filling ENG: Task with a trailing # Notes for agents",
    body: taskBody(`${taskAgentNotes}\n${notesForAgents}`),
    template: taskTemplate,
  },
])("passes $name", ({ body, template, args }) => {
  expect(check(body, template, args)).toEqual({ exitCode: 0, printed: "" });
});

test.each([
  {
    name: "a ticket without Problem",
    body: doneWhen,
    finding: 'body.md:1: missing "## Problem"',
  },
  {
    name: "a ticket with Problem after Done when",
    body: `${doneWhen}\n${problem}`,
    finding: 'body.md:5: "## Problem" is out of order or repeated',
  },
  {
    name: "an ENG: Bug ticket without Impact",
    body: bugBody.replace(impact, ""),
    template: bugTemplate,
    finding: 'body.md:1: missing "## Impact"',
  },
  {
    name: "an ENG: Bug ticket without the Agent notes block",
    body: bugBody.replace(bugAgentNotes, ""),
    template: bugTemplate,
    finding: 'body.md:1: missing "+++ Agent notes"',
  },
  {
    name: "an ENG: Task ticket with # Notes for agents before the Agent notes block",
    body: taskBody(`${notesForAgents}\n${taskAgentNotes}`),
    template: taskTemplate,
    finding: '"+++ Agent notes" is out of order or repeated',
  },
  {
    name: "a ticket with # Notes for agents and no template",
    body: ticketBody(`\n${notesForAgents}`),
    finding: 'body.md:9: unexpected heading "# Notes for agents"',
  },
  {
    name: "an ENG: Bug ticket whose Evidence shows no witness",
    body: bugBody.replace("Datadog trace: https://app.datadoghq.com/apm/trace/123", "The Datadog trace."),
    template: bugTemplate,
    finding: 'body.md:18: "## Evidence" shows no witness',
  },
  {
    name: "an ENG: Bug ticket whose Evidence holds only inline code",
    body: bugBody.replace("Datadog trace: https://app.datadoghq.com/apm/trace/123", "Ran `npm test`."),
    template: bugTemplate,
    finding: 'body.md:18: "## Evidence" shows no witness',
  },
  {
    name: "a ticket whose Done when has no check",
    body: ticketBody().replace("- [ ] A 50,000", "A 50,000"),
    finding: 'body.md:5: "## Done when" has no "- [ ]" check',
  },
  {
    name: "a ticket with a long dash",
    body: ticketBody("", problem.replace("fail for", "fail \u2014 for")),
    finding: "body.md:3: long dash, use a period or a comma",
  },
  {
    name: "a ticket with text before the first heading",
    body: `Exports are broken.\n\n${ticketBody()}`,
    finding: "body.md:1: text before the first section",
  },
  {
    name: "a ticket with a template comment left in",
    body: ticketBody("\n<!-- Describe the context. -->\n"),
    finding: "body.md:9: template comment left in",
  },
  {
    name: "a ticket with a local path inside a code block",
    body: ticketBody(`\n\`\`\`\n${homedir()}/.local/state/export.log\n\`\`\`\n`),
    finding: `body.md:10: "${homedir()}/.local/state/export.log" names a place on your machine`,
  },
  {
    name: "a ticket naming the state folder",
    body: ticketBody("\nThe log sits in the state folder.\n"),
    finding: 'body.md:9: "state folder" names a place on your machine',
  },
  {
    name: "a title without an area",
    body: ticketBody(),
    args: ["--title", "Exports fail"],
    finding: 'body.md:title: title is not "area: symptom"',
  },
  {
    name: "a title ending in a period",
    body: ticketBody(),
    args: ["--title", "export: fails over 10,000 rows."],
    finding: "body.md:title: title ends with punctuation",
  },
])("fails $name", ({ body, template, args, finding }) => {
  const { exitCode, printed } = check(body, template, args);

  expect(printed).toContain(finding);
  expect(exitCode).toBe(1);
});

test("counts a place word inside a local path as one finding", () => {
  const { printed } = check(ticketBody("\nThe log is in ~/x/state-folder/y\n"));

  expect(printed.trim().split("\n")).toHaveLength(1);
  expect(printed).toContain('body.md:9: "~/x/state-folder/y" names a place on your machine');
});

test.each([
  { name: "no body file", args: [] },
  { name: "the old ticket <body-file> form", args: ["ticket", "body.md"] },
  { name: "the dropped --changed-files flag", args: ["body.md", "--changed-files", "files.txt"] },
  { name: "a flag without a value", args: ["body.md", "--title"] },
])("refuses $name", ({ args }) => {
  const run = Bun.spawnSync([process.execPath, join(import.meta.dir, "check-body.ts"), ...args]);

  expect(run.stdout.toString()).toBe("");
  expect(run.stderr.toString()).toContain("check-body: expected <body-file>");
  expect(run.exitCode).toBe(64);
});

test("refuses a template with no headings", () => {
  const { exitCode, printed } = check(ticketBody(), "Fill this in.\n");

  expect(printed).toBe("");
  expect(exitCode).toBe(64);
});
