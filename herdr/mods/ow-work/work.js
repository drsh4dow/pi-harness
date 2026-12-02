// Which state folder the panels show: the one of the focused pi agent's root. Each pi writes the folder it last wrote to
// as the `pi.state` label on its own terminal (~/.pi/src/features/state-folder), so this file reads labels and walks
// parents. state.js parses the files. ow-tabs counts waiting items with a copy of `stateFolder`.
import { focused, panes, terminals } from "herdr";

const LABEL = "pi.state";

// The terminal the person is looking at: the focused pane's, or the one an agent block shows.
function focusedTerminal() {
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return pane?.terminal ?? f?.terminal ?? f?.agent ?? null;
}

// The state folder of the focused terminal's highest labeled ancestor, so a delegate shows its root's work.
export function stateFolder() {
  const byAddress = new Map(terminals().map((t) => [t.address, t]));
  let folder = null;
  for (let t = byAddress.get(focusedTerminal()); t; t = byAddress.get(t.parent)) folder = t.labels?.[LABEL] || folder;
  return folder;
}
