#!/usr/bin/env node
// Print each problem in a ticket body, one per line, as <body-file>:<line>: <problem>.
// Exit: 0 clean, 1 problems, 64 bad argument or unreadable file.

// Without import statements the file runs as CommonJS or as an ES module, so a
// copy of the skill under any package.json runs without a warning.
const { readFileSync } = process.getBuiltinModule("node:fs");
const { homedir } = process.getBuiltinModule("node:os");

// "+++" opens a Linear collapsible block.
type Marker = "##" | "+++" | "#";

type SectionRule = { heading: string; marker: Marker; required: boolean };

type Line = { number: number; text: string };

type Section = { heading: string; marker: Marker; line: number; lines: Line[] };

type Body = { preamble: Line[]; sections: Section[]; lines: Line[] };

type Finding = { where: number | "title"; message: string };

type Arguments = {
  bodyFile: string;
  title: string | undefined;
  template: string | undefined;
};

class Failure {
  readonly message: string;

  constructor(message: string) {
    this.message = message;
  }
}

const defaultShape: readonly SectionRule[] = [
  { heading: "Problem", marker: "##", required: true },
  { heading: "Done when", marker: "##", required: true },
  { heading: "Non-goals", marker: "##", required: false },
  { heading: "Suggested approach", marker: "##", required: false },
  { heading: "Context", marker: "##", required: false },
];

const usage = "expected <body-file> [--title <title>] [--template <file>]";

function parseArguments(argv: readonly string[]): Arguments | Failure {
  const [bodyFile, ...options] = argv;

  if (bodyFile === undefined) return new Failure(usage);

  let title: string | undefined;
  let template: string | undefined;

  for (let index = 0; index < options.length; index += 2) {
    const value = options[index + 1];

    if (value === undefined) return new Failure(usage);

    if (options[index] === "--title") {
      title = value;
    } else if (options[index] === "--template") {
      template = value;
    } else {
      return new Failure(usage);
    }
  }

  return { bodyFile, title, template };
}

function readText(path: string): string | Failure {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    return new Failure(`cannot read ${path}: ${error instanceof Error ? error.message : error}`);
  }
}

function parseBody(text: string): Body {
  const lines = text
    .replace(/^---\n[\s\S]*?\n---\n/, (frontmatter) =>
      "\n".repeat(frontmatter.split("\n").length - 1),
    )
    .split("\n")
    .map((line, index) => ({ number: index + 1, text: line.replace(/\r$/, "") }));
  const preamble: Line[] = [];
  const sections: Section[] = [];
  const inFence = fenced(lines);

  for (const [index, line] of lines.entries()) {
    const opener = inFence[index] ? null : sectionOpener(line.text);
    const current = sections.at(-1);

    if (opener) {
      sections.push({ ...opener, line: line.number, lines: [] });
    } else if (current === undefined) {
      preamble.push(line);
    } else {
      current.lines.push(line);
    }
  }

  return { preamble, sections, lines };
}

function sectionOpener(text: string): { heading: string; marker: Marker } | null {
  const heading = text.match(/^## +(.+?)\s*#*\s*$/);

  if (heading) return { heading: heading[1], marker: "##" };

  const block = text.match(/^\+\+\+ +(.+?)\s*$/);

  if (block) return { heading: block[1], marker: "+++" };

  const notes = text.match(/^# +(notes for agents)\s*$/i);

  if (notes) return { heading: notes[1], marker: "#" };

  return null;
}

function templateShape(template: string): SectionRule[] | Failure {
  const optional = new Set(defaultShape.filter((rule) => !rule.required).map(headingKey));
  const sections = parseBody(template).sections;

  if (sections.length === 0) return new Failure("the template has no ## headings or +++ blocks");

  const rules = sections.map(({ heading, marker }) => ({
    heading,
    marker,
    required: !optional.has(headingKey({ heading, marker })),
  }));

  return [...rules, { heading: "Notes for agents", marker: "#", required: false }];
}

function display(heading: { heading: string; marker: Marker }) {
  return `${heading.marker} ${heading.heading}`;
}

function headingKey(heading: { heading: string; marker: Marker }) {
  return display(heading).toLowerCase();
}

function headingFindings(body: Body, shape: readonly SectionRule[]): Finding[] {
  const findings: Finding[] = [];
  const order = shape.map(headingKey);
  const expected = shape.map(display).join(", ");
  let previous = -1;

  for (const section of body.sections) {
    const position = order.indexOf(headingKey(section));

    if (position === -1) {
      findings.push({
        where: section.line,
        message: `unexpected heading "${display(section)}", use these in order: ${expected}`,
      });
    } else if (position <= previous) {
      findings.push({
        where: section.line,
        message: `"${display(section)}" is out of order or repeated, use these in order: ${expected}`,
      });
    } else {
      previous = position;
    }
  }

  const present = new Set(body.sections.map(headingKey));

  for (const rule of shape) {
    if (rule.required && !present.has(headingKey(rule))) {
      findings.push({ where: 1, message: `missing "${display(rule)}"` });
    }
  }

  return findings;
}

function sectionNamed(body: Body, names: readonly string[]) {
  return body.sections.find((section) => names.includes(headingKey(section)));
}

// Marks each line that opens, sits inside, or closes a fenced block. A fence closes only on
// the same character repeated at least as often, so a pasted body that holds ``` blocks
// inside a ```` block stays one block.
function fenced(lines: readonly Line[]): boolean[] {
  let open: string | undefined;

  return lines.map((line) => {
    const marker = line.text.match(/^\s*(`{3,}|~{3,})(.*)$/);

    if (open === undefined) {
      open = marker?.[1];
      return marker !== null;
    }

    if (
      marker !== null &&
      marker[1][0] === open[0] &&
      marker[1].length >= open.length &&
      marker[2].trim() === ""
    ) {
      open = undefined;
    }

    return true;
  });
}

function proseLines(lines: readonly Line[]) {
  const inFence = fenced(lines);

  return lines.filter((_, index) => !inFence[index]);
}

function contentFindings(body: Body): Finding[] {
  const findings: Finding[] = [];

  for (const line of body.preamble) {
    const text = line.text.trim();

    // The tracker records put a "Blocked by:" line first where the tracker has no native edge.
    if (text !== "" && !text.startsWith("<!--") && !/^Blocked by:/.test(text)) {
      findings.push({
        where: line.number,
        message: "text before the first section, start at the first ## heading",
      });
      break;
    }
  }

  for (const line of proseLines(body.lines)) {
    if (/[\u2013\u2014]/.test(line.text)) {
      findings.push({ where: line.number, message: "long dash, use a period or a comma" });
    }

    if (line.text.includes("<!--")) {
      findings.push({
        where: line.number,
        message: "template comment left in, replace or delete it",
      });
    }
  }

  const proof = sectionNamed(body, ["## evidence", "## verification"]);
  // A witness is something the reviewer sees: pasted output, a table, media, or a link.
  // Inline code alone names a command without showing what it printed, unless it pairs the
  // output before and after, as in `a-61 end` → `a-61 b-62 end`.
  const witness = /https?:\/\/|!\[|<img|<video|<details|^\s*(```|~~~)|^\s*\||`[^`]+`\s*→\s*`[^`]+`/;

  if (proof !== undefined && !proof.lines.some((line) => witness.test(line.text))) {
    findings.push({
      where: proof.line,
      message: `"${display(proof)}" shows no witness, paste the output, or add the table, media, or CI link that shows before and after`,
    });
  }

  const doneWhen = sectionNamed(body, ["## done when", "## acceptance criteria"]);

  if (
    doneWhen !== undefined &&
    !doneWhen.lines.some((line) => /^\s*- \[[ xX]\] \S/.test(line.text))
  ) {
    findings.push({
      where: doneWhen.line,
      message: `"${display(doneWhen)}" has no "- [ ]" check`,
    });
  }

  return findings;
}

// Places on the author's machine, which no reviewer can open. Pasted CI logs hold /home/runner/
// and bare /tmp/ paths, so neither is here.
const localPaths = [`${homedir()}/`, "~/", ".local/state/", ".worktrees/", "pi-delegates-"];
const localPlace = /\b(state[ -]folder|scratchpad|on the author's machine)\b/gi;

// Code blocks count too, since a pasted log can carry a local path. A place word inside a
// local path is part of that one hit.
function localPathFindings(body: Body): Finding[] {
  return body.lines.flatMap((line) => {
    const words = line.text.split(/[\s`"()<>[\]]+/);
    const paths = words.filter((word) => localPaths.some((path) => word.includes(path)));
    const rest = words.filter((word) => !paths.includes(word)).join(" ");
    const places = rest.match(localPlace) ?? [];

    return [...paths, ...places].map((hit) => ({
      where: line.number,
      message: `"${hit}" names a place on your machine that no reviewer can open, paste what it holds or cut it`,
    }));
  });
}

function titleFindings(title: string): Finding[] {
  if (/[.\u2013\u2014]$/.test(title.trim())) {
    return [{ where: "title", message: "title ends with punctuation" }];
  }

  if (!/^[^:\s][^:]*: \S/.test(title)) {
    return [{ where: "title", message: 'title is not "area: symptom"' }];
  }

  return [];
}

function order(finding: Finding) {
  return finding.where === "title" ? 0 : finding.where;
}

function main(): number {
  const args = parseArguments(process.argv.slice(2));

  if (args instanceof Failure) {
    console.error(`check-body: ${args.message}`);
    return 64;
  }

  const text = readText(args.bodyFile);

  if (text instanceof Failure) {
    console.error(`check-body: ${text.message}`);
    return 64;
  }

  let shape = defaultShape;

  if (args.template !== undefined) {
    const template = readText(args.template);
    const parsed = template instanceof Failure ? template : templateShape(template);

    if (parsed instanceof Failure) {
      console.error(`check-body: ${args.template}: ${parsed.message}`);
      return 64;
    }

    shape = parsed;
  }

  const body = parseBody(text);
  const problems = [
    ...(args.title === undefined ? [] : titleFindings(args.title)),
    ...headingFindings(body, shape),
    ...contentFindings(body),
    ...localPathFindings(body),
  ];

  for (const finding of problems.sort((a, b) => order(a) - order(b))) {
    console.log(`${args.bodyFile}:${finding.where}: ${finding.message}`);
  }

  return problems.length === 0 ? 0 : 1;
}

process.exitCode = main();
