const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");

function lines(text) {
  let fence = null, section = null, waiting = false;
  const listIndents = [];
  return text.split(/\r?\n/).map((line) => {
    const content = line.trimStart();
    const depth = line.length - content.length;
    if (fence && content && depth < fence.indent) fence = null;
    if (!fence && content) {
      while (listIndents.length && depth < listIndents.at(-1)) listIndents.pop();
      const bullet = content.match(/^(?:[-*+]|\d+[.)])[ \t]+/);
      const thematicBreak = /^([-*])(?:[ \t]*\1){2,}[ \t]*$/.test(content);
      if (bullet && !thematicBreak) listIndents.push(depth + bullet[0].length);
    }
    const match = content.match(/^(`{3,}|~{3,})\s*(.*)$/);
    const fenced = fence !== null || match !== null;
    if (!fence && match) {
      const parent = depth >= 4 ? listIndents.at(-1) ?? 0 : 0;
      const indent = /^ {0,3}$/.test(line.slice(parent, depth)) ? parent : depth;
      fence = { indent, marker: match[1] };
    } else if (fence && match && !match[2] && match[1].startsWith(fence.marker)) {
      if (/^ {0,3}$/.test(line.slice(fence.indent, depth))) fence = null;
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
