import { expect, mock, test } from "bun:test";

const world = {
  focused: null,
  panes: [{ pane: "p1", terminal: "leaf" }],
  terminals: [
    { address: "root", parent: null, labels: { "pi.state": "/state/root" } },
    { address: "child", parent: "root", labels: { "pi.state": "/state/child" } },
    { address: "leaf", parent: "child", labels: {} },
  ],
};
const stubs = (names) => Object.fromEntries(names.map((name) => [name, () => {}]));
mock.module("herdr", () => ({
  ...stubs(["spaces", "run", "openOverlay", "theme", "window", "layout", "settings", "readTextFile"]),
  focused: () => world.focused,
  panes: () => world.panes,
  terminals: () => world.terminals,
}));
mock.module("gpui-kit", () => ({ ...stubs(["div", "svg", "image"]), View: class {} }));
mock.module("gpui-base", () => stubs(["h_flex", "ScrollHandle"]));

const copies = [
  ["ow-work", (await import("./work.js")).stateFolder],
  ["ow-tabs", (await import("../ow-tabs/main.js")).stateFolder],
];
const focus = { pane: null, terminal: null, agent: null };

test.each(copies)("%s shows the state folder of the focused terminal's highest labeled ancestor", (_mod, stateFolder) => {
  const shown = (focused) => {
    world.focused = focused;
    return stateFolder();
  };

  expect([
    shown({ ...focus, pane: "p1" }),
    shown({ ...focus, terminal: "child" }),
    shown({ ...focus, agent: "leaf" }),
    shown(null),
  ]).toEqual(["/state/root", "/state/root", "/state/root", null]);
});
