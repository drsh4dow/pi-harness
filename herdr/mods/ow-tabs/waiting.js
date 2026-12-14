export function waitingCount(text) {
  let fence = null, section = null, waiting = false, count = 0;
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^ {0,3}(`{3,}|~{3,})\s*(.*)$/);
    const fenced = fence !== null || match !== null;
    if (fence === null && match) fence = match[1];
    else if (fence !== null && match && match[2] === "" && match[1].startsWith(fence)) fence = null;
    if (fenced) continue;
    const heading = line.match(/^(#{1,6})(?:\s|$)/);
    if (heading) {
      const name = line.trimEnd();
      if (heading[1].length <= 2) section = name;
      waiting = section === "## Waiting on you" || (section === "## Progress" && name === "### Waiting on you");
    }
    if (!waiting) continue;
    const bullet = section === "## Progress" ? /^[-*+]\s+\S/ : /^- \*\*.+?\*\*/;
    if (bullet.test(line)) count++;
  }
  return count;
}
