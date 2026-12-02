// A copy of `lines` and `waiting` in ow-work/state.js, which a mod cannot import: the Actions button counts the items
// the Actions panel shows. ow-work/state.test.js runs both copies against the same fixtures.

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

export const waitingCount = (text) =>
  lines(text).filter((l) => l.section === "## Waiting on you" && !l.fenced && /^- \*\*.+?\*\*/.test(l.line)).length;
