import { expect, test } from "bun:test";
import { checks } from "../../../src/features/state-folder/checks.ts";
import { waitingCount } from "../ow-tabs/waiting.js";
import { steps, waiting } from "./state.js";

const fixture = (name) => Bun.file(`${import.meta.dir}/fixtures/${name}`).text();
const check = (text) => checks.get("STATE.md").problems(new TextEncoder().encode(text)).map(({ line }) => line);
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

test("the step after the last done one is the current one, and a skip keeps its reason", async () => {
  const [feature] = steps(await fixture("items.md")).groups;

  expect(feature.items.map((i) => [i.text, i.current ?? false, i.reason])).toEqual([
    ["Name the acceptance criteria", false, null],
    ["Trace the affected subsystem", true, null],
    ["Run architect", false, "no one-way door"],
  ]);
});
