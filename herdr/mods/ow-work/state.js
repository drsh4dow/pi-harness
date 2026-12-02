// The parsers of a state folder's files, kept free of imports so `bun test` runs them against the fixtures the
// harness's STATE.md check runs on (state.test.js). ow-tabs/waiting.js holds a copy of `lines` and `waiting`.

// Bold and code marks read as noise in a plain line.
const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");

// Each line with whether a code fence holds it and the `## ` section it sits in. A fenced `## ` opens no section.
function lines(text) {
  let fence = null, section = null;
  return text.split("\n").map((line) => {
    const match = line.match(/^\s*(`{3,}|~{3,})\s*(.*)$/);
    const fenced = fence !== null || match !== null;
    if (fence === null && match) fence = match[1];
    else if (fence !== null && match && match[2] === "" && match[1].startsWith(fence)) fence = null;
    if (!fenced && line.startsWith("## ")) section = line.trimEnd();
    return { line, fenced, section };
  });
}

const inSection = (text, name) => lines(text).filter((l) => l.section === name).slice(1);

// STATE.md `## Waiting on you`: an item starts at a top-level `- **<lead>**` line and runs to the next top-level
// `- ` line. Its lead is the title and the rest is the markdown body. A bullet with no bold lead is no item.
export function waiting(text) {
  const items = [];
  let item = null;
  for (const { line, fenced } of inSection(text, "## Waiting on you")) {
    const lead = fenced ? null : line.match(/^- \*\*(.+?)\*\*\s*(.*)$/);
    if (lead) { item = { title: plain(lead[1]).replace(/\.$/, ""), body: [lead[2]] }; items.push(item); continue; }
    if (!fenced && line.startsWith("- ")) { item = null; continue; }
    item?.body.push(line);
  }
  return items.map((i) => ({ title: i.title, body: i.body.join("\n").trim() }));
}

// STATE.md `## Steps`: `### <name>` opens a group, `- [ ] n. text` is open, `- [x]` done, `- [-] ... skip: <reason>`
// skipped. The first open item is the current one. Any other line is kept as text in its group.
export function steps(text) {
  const groups = [];
  let group = null;
  for (const { line } of inSection(text, "## Steps")) {
    if (!line.trim()) continue;
    const heading = line.match(/^###\s+(.*)$/);
    if (heading) { group = { name: plain(heading[1]), items: [] }; groups.push(group); continue; }
    if (!group) { group = { name: null, items: [] }; groups.push(group); }
    const item = line.match(/^\s*[-*]\s+\[([ xX-])\]\s+(?:(\d+)\.\s+)?(.*)$/);
    if (!item) { group.items.push({ state: "text", text: line.trim() }); continue; }
    const state = item[1] === " " ? "open" : item[1] === "-" ? "skipped" : "done";
    const skip = state === "skipped" ? item[3].match(/^(.*?)\s*skip:\s*(.*)$/) : null;
    group.items.push({ state, number: item[2] ?? null, text: plain(skip ? skip[1] : item[3]).replace(/\.$/, ""), reason: skip?.[2] ?? null });
  }
  const items = groups.flatMap((g) => g.items).filter((i) => i.state !== "text");
  const current = items.find((i) => i.state === "open");
  if (current) current.current = true;
  return { groups, total: items.length, resolved: items.filter((i) => i.state !== "open").length };
}

// decisions.tsv, newest first. A `start` row marks where a run began; a line without six cells is kept as text.
// `line` counts from the top of the file, so it names the same row as the file grows.
export function trail(text) {
  const rows = [];
  for (const [line, content] of text.split("\n").entries()) {
    if (!content.trim() || content.startsWith("ts\tphase\t")) continue;
    const cells = content.split("\t");
    if (cells.length !== 6) { rows.push({ kind: "text", line, text: content.replaceAll("\t", "  ") }); continue; }
    const [ts, phase, decision, why, evidence, result] = cells;
    rows.push({ kind: phase === "start" ? "start" : "row", line, ts, phase, decision, why, evidence, result });
  }
  return rows.reverse();
}
