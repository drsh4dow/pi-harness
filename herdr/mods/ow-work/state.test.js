import { expect, test } from "bun:test";
import { waitingCount } from "../ow-tabs/waiting.js";
import { steps, trail, waiting } from "./state.js";

const fixture = (name) => Bun.file(`${import.meta.dir}/fixtures/${name}`).text();
const stepStates = (text) => steps(text).groups.map((g) => [g.name, g.items.map((i) => i.state)]);

test.each([
  ["no-sections.md", { titles: [], steps: [] }],
  ["empty-sections.md", { titles: [], steps: [] }],
  [
    "items.md",
    {
      titles: ["Merge PR 3", "Rotate the deploy key"],
      steps: [["Feature", ["done", "open", "skipped"]], ["task", ["open"]]],
    },
  ],
  ["unled-bullet.md", { titles: ["Pick a name", "Approve the spend"], steps: [] }],
  ["other-headings.md", { titles: ["Answer the survey"], steps: [[null, ["open"]]] }],
  ["progress.md", { titles: ["Choose a start date"], steps: [[null, ["text"]], ["Next", ["text"]]] }],
])("the Actions panel, tab badge and Trace panel agree on %s", async (name, want) => {
  const text = await fixture(name);

  expect({
    titles: waiting(text).map((i) => i.title),
    badge: waitingCount(text),
    steps: stepStates(text),
  }).toEqual({ ...want, badge: want.titles.length });
});

test("legacy waiting items may sit under subheadings", () => {
  const text = "## Waiting on you\n### Blockers\n- **Sign off.**\n### Later\n- **Pick a date.**\n## Steps\n- **Not a decision.**";

  expect(waitingCount(text)).toBe(2);
  expect(waiting(text).map((item) => item.title)).toEqual(["Sign off", "Pick a date"]);
});

test("Progress separates waiting items from checkboxes and stops each item at the next heading", () => {
  const text = `## Progress
- [x] Read the CSV.
### Waiting on you
- **Choose a format.** CSV or JSON?
- Pick a name.
  Use the same name for both.
#### Notes
- **Not a question.**
- [ ] Check the output.
## Other
- [ ] Not a step.`;

  expect(waiting(text)).toEqual([
    { title: "Choose a format", body: "CSV or JSON?" },
    { title: "Pick a name", body: "Use the same name for both." },
  ]);
  expect(waitingCount(text)).toBe(2);
  expect(steps(text)).toMatchObject({ resolved: 1, total: 2 });
  expect(stepStates(text)).toEqual([[null, ["done"]], ["Notes", ["text", "open"]]]);
});

test("ungrouped Progress content after a grouped legacy Steps section gets its own group", () => {
  const text = "## Steps\n### Feature\n- [x] Old step.\n## Progress\n- [ ] New step.\nEvidence.\n### Next\n- [ ] Later.";

  expect(stepStates(text)).toEqual([["Feature", ["done"]], [null, ["open", "text"]], ["Next", ["open"]]]);
});

test("an indented code sample cannot hide later progress or actions", () => {
  const text = "    ```\n\n## Progress\n- [ ] Next.\n### Waiting on you\n- **Reply.**\n";

  expect(stepStates(text)).toEqual([[null, ["open"]]]);
  expect(waiting(text)).toEqual([{ title: "Reply", body: "" }]);
  expect(waitingCount(text)).toBe(1);
});

test("Trace skips nested examples but keeps real steps at the same indentation", () => {
  const text = "## Progress\n- [ ] Real.\n  - Example:\n\n    ```md\n    - [ ] Fake.\n    ```\n    - [x] Done.\n    ~~~\n- [ ] Next.";

  expect(stepStates(text)).toEqual([[null, ["open", "text", "done", "open"]]]);
});

test.each(["- - -", "* * *"])("a thematic break (%s) does not start a list around an indented sample", (rule) => {
  const text = `## Progress\n${rule}\n\n    ~~~md\n  - [ ] Real.\n- [ ] Next.`;

  const { total, groups } = steps(text);
  expect(total).toBe(2);
  expect(groups[0].items.find((item) => item.current)?.text).toBe("Real");
});

test("a list example can use less indentation than its opening fence", () => {
  const text = "## Progress\n- Example:\n\n    ```md\n  - [ ] Fake.\n    ```\n- [ ] Real.";

  expect(steps(text).total).toBe(1);
  expect(steps(text).groups[0].items.at(-1)).toMatchObject({ text: "Real", current: true });
});

test("fenced checkboxes and headings cannot add legacy steps or end an action", () => {
  const text = "## Waiting on you\n~~~md\n## Steps\n- **Example.**\n~~~\n- **Reply.**\n## Steps\n```\n- [ ] Example.\n```\n";
  expect(waitingCount(text)).toBe(1);
  expect(waiting(text)).toEqual([{ title: "Reply", body: "" }]);
  expect(steps(text).groups).toEqual([]);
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
