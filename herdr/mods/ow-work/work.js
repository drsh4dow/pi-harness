import { focused, panes, terminals } from "herdr";

const LABEL = "pi.state";

function focusedTerminal() {
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return pane?.terminal ?? f?.terminal ?? f?.agent ?? null;
}

export function stateFolder() {
  const byAddress = new Map(terminals().map((t) => [t.address, t]));
  let folder = null;
  for (let t = byAddress.get(focusedTerminal()); t; t = byAddress.get(t.parent)) folder = t.labels?.[LABEL] || folder;
  return folder;
}
