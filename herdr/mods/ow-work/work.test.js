import { expect, mock, test } from "bun:test";

const world = {
  focused: null,
  panes: [{ pane: "p1", terminal: "leaf" }],
};
mock.module("herdr", () => ({
  spaces: () => [],
  run: () => {},
  openOverlay: () => {},
  theme: () => ({}),
  window: () => null,
  settings: () => ({}),
  layout: () => ({ id: "panel-body", children: [{ id: "actions" }, { id: "trace" }] }),
  readTextFile: async (path) => path.endsWith("/decisions.tsv") ? null : world.read(path),
  props: () => ({ view: world.view }),
  focused: () => world.focused,
  panes: () => world.panes,
  terminals: () => world.terminals,
}));

function element() {
  return new Proxy({
    text: [], widths: [],
    w(width) { this.widths.push(width); return this; },
    child(value) {
      this.text.push(...(value.text ?? [value]));
      this.widths.push(...(value.widths ?? []));
      return this;
    },
    children(values) { for (const value of values) this.child(value); return this; },
    when(show, apply) { return show ? apply(this) : this; },
  }, { get: (node, key, view) => node[key] ?? (() => view) });
}

mock.module("gpui-kit", () => ({
  View: class {}, div: element, svg: element, image: element,
  list: (_id, count, _key, row) => element().children(Array.from({ length: count }, (_, i) => row(i))),
}));
mock.module("gpui-base", () => ({
  h_flex: element, v_flex: element, ScrollHandle: { new: element },
  TextView: { markdown: (_id, text) => element().child(text) }, Scrollbar: { vertical: element },
}));

const { default: Tabs, stateFolder } = await import("../ow-tabs/main.js");
const { default: Work } = await import("./main.js");
const copies = [
  ["ow-work", (await import("./work.js")).stateFolder],
  ["ow-tabs", stateFolder],
];
const focus = { pane: null, terminal: null, agent: null };

test.each(copies)("%s shows the state folder of the focused terminal's highest labeled ancestor", (_mod, stateFolder) => {
  world.terminals = [
    { address: "root", parent: null, labels: { "pi.state": "/state/root" } },
    { address: "child", parent: "root", labels: { "pi.state": "/state/child" } },
    { address: "leaf", parent: "child", labels: {} },
  ];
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

function panels() {
  const root = { address: "primary", labels: {} };
  world.terminals = [root, { address: "worker", parent: root.address }];
  world.focused = { terminal: root.address };
  const pending = [];
  const cx = {
    timer: { every() {}, after() {} }, notify() {},
    spawn: (fn) => pending.push(fn(cx)),
  };
  const tabs = new Tabs(), actions = new Work(), trace = new Work();
  const storage = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => null };
    tabs.init({}, cx);
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
  world.view = "actions";
  actions.init({}, cx);
  world.view = "trace";
  trace.init({}, cx);
  return {
    root,
    settle: () => Promise.all(pending.splice(0)),
    render() {
      const body = trace.render(cx);
      return {
        tabs: tabs.render(cx).text,
        actions: actions.render(cx).text,
        trace: body.text,
        bars: body.widths.filter((width) => String(width).endsWith("%")),
      };
    },
  };
}

test("the badge, cards and Trace follow the root's selection without a decision trail", async () => {
  const { root, render, settle } = panels();
  const files = {
    "/items/STATE.md": await Bun.file(`${import.meta.dir}/fixtures/items.md`).text(),
    "/progress/STATE.md": await Bun.file(`${import.meta.dir}/fixtures/progress.md`).text(),
  };
  world.read = (path) => files[path] ?? null;

  root.labels["pi.state"] = "/items";
  render();
  await settle();
  const legacy = render();
  expect(legacy.tabs).toContain("2");
  expect(legacy.actions).toContain("2 waiting");
  expect(legacy.actions).toContain("Merge PR 3");
  expect(legacy.actions).toContain("Rotate the deploy key");
  expect(legacy.trace).toContain("Trace the affected subsystem");
  expect(legacy.bars).toEqual(["50%"]);

  root.labels["pi.state"] = "/progress";
  expect(render().tabs).not.toContain("2");
  await settle();
  const current = render();
  expect(current.tabs).toContain("1");
  expect(current.actions).toContain("1 waiting");
  expect(current.actions).toContain("Choose a start date");
  expect(current.actions).not.toContain("Merge PR 3");
  expect(current.trace).toContain("The check still includes an archived row.");
  expect(current.trace).not.toContain("0 of 0");
  expect(current.bars).toEqual([]);
  world.focused = { terminal: "worker" };
  expect(render()).toEqual(current);

  delete root.labels["pi.state"];
  const cleared = render();
  expect(cleared.tabs).not.toContain("1");
  expect(cleared.actions).toContain("No work here");
  expect(cleared.trace).toContain("No work here");
});

test("a failed read or late reply cannot restore another selection's badge, cards or steps", async () => {
  const { root, render, settle } = panels();
  const late = Promise.withResolvers();
  const previous = "## Waiting on you\n- **Old question.**\n## Steps\n- [x] Old step.";
  root.labels["pi.state"] = "/first";
  world.read = () => previous;
  render();
  await settle();
  expect(render().tabs).toContain("1");

  root.labels["pi.state"] = "/unreadable";
  world.read = () => { throw new Error("denied"); };
  render();
  await settle();
  const failed = render();
  expect(failed.tabs).not.toContain("1");
  expect(failed.actions).toContain("denied");
  expect(failed.trace).toContain("denied");

  root.labels["pi.state"] = "/first";
  world.read = () => late.promise;
  render();
  const pending = settle();
  delete root.labels["pi.state"];
  render();
  root.labels["pi.state"] = "/first";
  world.read = () => "## Progress\nNew note.";
  render();
  await settle();
  const current = render();
  expect(current.trace).toContain("New note.");
  expect(current.actions).toContain("Nothing waits on you");
  late.resolve(previous);
  await pending;
  expect(render()).toEqual(current);
});
