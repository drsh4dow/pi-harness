import { expect, test } from "bun:test";
import { stateCheck } from "../../../src/features/state-folder/state-file/index.ts";
import { waitingCount } from "../ow-tabs/waiting.js";
import { steps, trail, waiting } from "./state.js";

const fixture = (name) => Bun.file(`${import.meta.dir}/fixtures/${name}`).text();
const check = (text) => stateCheck.problems(new TextEncoder().encode(text)).map(({ line }) => line);
const stepStates = (text) => steps(text).groups.map((g) => [g.name, g.items.map((i) => i.state)]);

test.each([
  ["no-sections.md", { rejected: [], titles: [], steps: [] }],
  ["empty-sections.md", { rejected: [], titles: [], steps: [] }],
  [
    "items.md",
    {
      rejected: [],
      titles: ["Merge PR 3", "Rotate the deploy key"],
      steps: [["Feature", ["done", "open", "skipped"]], ["task", ["open"]]],
    },
  ],
  ["unled-bullet.md", { rejected: [5], titles: ["Pick a name", "Approve the spend"], steps: [] }],
  ["other-headings.md", { rejected: [], titles: ["Answer the survey"], steps: [[null, ["open"]]] }],
])("the STATE.md check, the Actions panel, the tab badge and the Trace panel agree on %s", async (name, want) => {
  const text = await fixture(name);

  expect({
    rejected: check(text),
    titles: waiting(text).map((i) => i.title),
    badge: waitingCount(text),
    steps: stepStates(text),
  }).toEqual({ ...want, badge: want.titles.length });
});

test("an item's body is the rest of its lead line and its continuation lines, fenced block included", async () => {
  const [, rotate] = waiting(await fixture("items.md"));

  expect(rotate.body).toBe(
    "The old one leaked into this log:\n  ```\n  - **not an item**\n  ## not a heading\n  ```\n  Tell me when it is done.",
  );
});

test("a fenced `## ` line opens no section", () => {
  const text = "## Waiting on you\n```\n## Steps\n```\n- **Reply.**\n";

  expect([waiting(text).map((i) => i.title), waitingCount(text)]).toEqual([["Reply"], 1]);
});

test("an item runs to the next top-level bullet, and a bullet with no bold lead is no item", () => {
  const text = "## Waiting on you\n- **Pick a name.** I used memory.\n  - **Sub.** Detail.\n- Rotate the key.\n  It leaked.\n- **Approve.** Paused.\n";

  expect(waiting(text)).toEqual([
    { title: "Pick a name", body: "I used memory.\n  - **Sub.** Detail." },
    { title: "Approve", body: "Paused." },
  ]);
});

test("a line in Steps that is no checkbox stays as text in its group", () => {
  const { groups, total } = steps("## Steps\n### Feature\n- [ ] 1. Do it.\nA note.\n");

  expect([groups[0].items.map((i) => [i.state, i.text]), total]).toEqual([
    [
      ["open", "Do it"],
      ["text", "A note."],
    ],
    1,
  ]);
});

test("the trail is newest first, names start rows, keeps short lines as text and counts lines from the top", () => {
  const rows = trail("ts\tphase\tdecision\twhy\tevidence\tresult\n1\tstart\ta\tb\tc\td\n2\tplan\te\tf\tg\th\na\tstray\tnote\n");

  expect(rows.map((r) => [r.kind, r.line, r.ts ?? r.text])).toEqual([
    ["text", 3, "a  stray  note"],
    ["row", 2, "2"],
    ["start", 1, "1"],
  ]);
});

test("the step after the last done one is the current one, and a skip keeps its reason", async () => {
  const [feature] = steps(await fixture("items.md")).groups;

  expect(feature.items.map((i) => [i.text, i.current ?? false, i.reason])).toEqual([
    ["Name the acceptance criteria", false, null],
    ["Trace the affected subsystem", true, null],
    ["Run architect", false, "no one-way door"],
  ]);
});
