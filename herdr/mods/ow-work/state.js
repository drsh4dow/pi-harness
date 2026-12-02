const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");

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
