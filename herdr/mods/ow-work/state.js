const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");

function lines(text) {
  let fence = null, section = null, waiting = false;
  return text.split(/\r?\n/).map((line) => {
    if (fence && line.trim() && !line.startsWith(fence.indent)) fence = null;
    const match = line.match(/^([ \t]*)(`{3,}|~{3,})\s*(.*)$/);
    const fenced = fence !== null || match !== null;
    if (!fence && match) {
      const indent = /^ {0,3}$/.test(match[1]) ? "" : match[1];
      fence = { indent, marker: match[2] };
    } else if (fence && match && !match[3] && match[2].startsWith(fence.marker)) {
      if (/^ {0,3}$/.test(match[1].slice(fence.indent.length))) fence = null;
    }
    const heading = !fenced && line.match(/^(#{1,6})(?:\s|$)/);
    if (heading) {
      const name = line.trimEnd();
      if (heading[1].length <= 2) section = name;
      waiting = section === "## Waiting on you" || (section === "## Progress" && name === "### Waiting on you");
    }
    return { line, fenced, section, heading, waiting };
  });
}

export function waiting(text) {
  const items = [];
  let item = null;
  for (const { line, fenced, section, heading, waiting } of lines(text)) {
    if (!waiting || heading) { item = null; continue; }
    const bullet = !fenced && line.match(/^[-*+]\s+(\S.*)$/);
    if (!bullet) { item?.body.push(line); continue; }
    if (section !== "## Progress" && !/^- \*\*.+?\*\*/.test(line)) { item = null; continue; }
    const lead = bullet[1].match(/^\*\*(.+?)\*\*\s*(.*)$/);
    item = { title: plain(lead?.[1] ?? bullet[1]).replace(/\.$/, ""), body: [lead?.[2] ?? ""] };
    items.push(item);
  }
  return items.map((i) => ({ title: i.title, body: i.body.join("\n").trim() }));
}

export function steps(text) {
  const groups = [];
  let group = null, groupSection = null, title = "Todo";
  for (const { line, fenced, section, waiting } of lines(text)) {
    if (section !== "## Steps" && section !== "## Progress") continue;
    if (section !== groupSection) { group = null; groupSection = section; }
    if (fenced || waiting || !line.trim() || line.trimEnd() === section) continue;
    if (section === "## Progress") title = "Progress";
    const heading = line.match(/^#{3,6}\s+(.*)$/);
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
  return { title, groups, total: items.length, resolved: items.filter((i) => i.state !== "open").length };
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
