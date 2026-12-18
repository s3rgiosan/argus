import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addGroup,
  viewportShrank,
  checkName,
  checklist,
  createGuard,
  deleteGroup,
  FLIP_LIMIT,
  FLIP_WINDOW,
  groupMenu,
  groupOf,
  guardStamp,
  guardPaused,
  memberKey,
  mergeOrder,
  moveGroup,
  orderKeep,
  newGroupId,
  pruneSpaces,
  allSpacesListed,
  readOrder,
  readStore,
  renameGroup,
  restoreOver,
  RESTORE_MAX,
  sections,
  setMember,
  sortRows,
  stickyKey,
} from "../lib/space-groups.js";

const EMPTY = { groups: [], members: {} };

test("readStore: bad values give an empty store", () => {
  for (const value of [null, undefined, "x", 5, [], { groups: "x" }, { groups: [], members: [] }]) {
    assert.deepEqual(readStore(value), EMPTY);
  }
});

test("readStore: drops bad groups and members", () => {
  const value = {
    groups: [
      { id: "a", name: " Example group " },
      { id: "a", name: "Dup" },
      { id: "", name: "x" },
      { id: "b", name: "" },
      { id: "c", name: "x".repeat(41) },
      null,
    ],
    members: { k1: "a", k2: "gone", k3: 5 },
  };
  assert.deepEqual(readStore(value), { groups: [{ id: "a", name: "Example group" }], members: { k1: "a" } });
});

test("readStore: returns a new object", () => {
  const value = { groups: [{ id: "a", name: "A" }], members: { k: "a" } };
  const store = readStore(value);
  store.groups.push({ id: "b", name: "B" });
  store.members.k2 = "a";
  assert.deepEqual(value, { groups: [{ id: "a", name: "A" }], members: { k: "a" } });
});

test("checkName: refuses empty, long, taken and reserved names", () => {
  const store = addGroup(EMPTY, "Example group", "a");
  assert.equal(checkName(store, ""), "Give the group a name.");
  assert.equal(checkName(store, "   "), "Give the group a name.");
  assert.equal(checkName(store, "x".repeat(41)), "Use 40 characters or fewer.");
  assert.equal(checkName(store, "x".repeat(40)), null);
  assert.equal(checkName(store, " example GROUP "), "Another group has this name.");
  assert.equal(checkName(store, "example GROUP", "a"), null);
  assert.equal(checkName(store, "no group"), "This name is kept for spaces without a group.");
  assert.equal(checkName(store, "Personal"), null);
});

test("addGroup, renameGroup, moveGroup, deleteGroup: edit a copy", () => {
  let store = addGroup(addGroup(addGroup(EMPTY, "A", "a"), "B", "b"), "C", "c");
  assert.deepEqual(store.groups.map((g) => g.id), ["a", "b", "c"]);
  const before = structuredClone(store);
  const moved = moveGroup(store, "c", -1);
  assert.deepEqual(moved.groups.map((g) => g.id), ["a", "c", "b"]);
  assert.deepEqual(moveGroup(store, "a", -1).groups.map((g) => g.id), ["a", "b", "c"]);
  assert.deepEqual(moveGroup(store, "c", 1).groups.map((g) => g.id), ["a", "b", "c"]);
  assert.deepEqual(moveGroup(store, "a", 1).groups.map((g) => g.id), ["b", "a", "c"]);
  assert.equal(renameGroup(store, "b", " Bee ").groups[1].name, "Bee");
  store = setMember(setMember(store, "k1", "a"), "k2", "b");
  const deleted = deleteGroup(store, "a");
  assert.deepEqual(deleted.groups.map((g) => g.id), ["b", "c"]);
  assert.deepEqual(deleted.members, { k2: "b" });
  assert.deepEqual(before.groups.map((g) => g.id), ["a", "b", "c"]);
  assert.equal(addGroup(EMPTY, " Trimmed ", "t").groups[0].name, "Trimmed");
});

test("setMember and pruneSpaces: set, remove and drop closed spaces", () => {
  let store = addGroup(EMPTY, "A", "a");
  store = setMember(store, "k", "a");
  assert.deepEqual(store.members, { k: "a" });
  assert.deepEqual(setMember(store, "k", null).members, {});
  assert.deepEqual(store.members, { k: "a" });
  const repo = JSON.stringify([null, "/home/test/example-repo/.git"]);
  const s1 = JSON.stringify(["space", "s1"]);
  const s2 = JSON.stringify(["space", "s2"]);
  store = { groups: store.groups, members: { [s1]: "a", [s2]: "a", [repo]: "a" } };
  assert.deepEqual(pruneSpaces(store, new Set(["s1"])).members, { [s1]: "a", [repo]: "a" });
});

test("newGroupId: a g- id from the time and random characters", () => {
  assert.match(newGroupId(0, () => 0.5), /^g-0-[0-9a-z]{6}$/);
  assert.notEqual(newGroupId(1000, () => 0.1), newGroupId(1000, () => 0.9));
});

// Rows in the shape of the shipped sidebar's ordered rows: `w` is the space, `g` its git info.
const row = (id, machine = null, repo = null) => ({ w: { id, machine }, g: repo ? { repo, name: repo } : null });
const keyOf = (r) => memberKey(r.w, r.g);
const ids = (rows) => rows.map((r) => r.w.id);
const two = () => addGroup(addGroup(EMPTY, "A", "A"), "B", "B");

test("memberKey: the repo, else the space", () => {
  const repo = JSON.stringify([null, "/home/test/example-repo/.git"]);
  assert.equal(memberKey({ id: "s1" }, { repo }), repo);
  assert.equal(memberKey({ id: "s1" }, null), JSON.stringify(["space", "s1"]));
  assert.equal(memberKey({ id: "s1" }, { repo: 5 }), JSON.stringify(["space", "s1"]));
});

test("groupOf: the group of a key, or null", () => {
  const store = setMember(two(), "k", "B");
  assert.equal(groupOf(store, "k"), "B");
  assert.equal(groupOf(store, "other"), null);
});

test("sortRows: groups in store order, no group last, stable", () => {
  const rows = [row("x"), row("a1"), row("b1"), row("a2"), row("b2")];
  let store = two();
  for (const id of ["a1", "a2"]) store = setMember(store, keyOf(row(id)), "B");
  for (const id of ["b1", "b2"]) store = setMember(store, keyOf(row(id)), "A");
  assert.deepEqual(ids(sortRows(rows, store, keyOf)), ["b1", "b2", "a1", "a2", "x"]);
  assert.deepEqual(ids(rows), ["x", "a1", "b1", "a2", "b2"]);
});

test("sortRows: a worktree stays after its main checkout", () => {
  const rows = [row("b", null, "rb"), row("m", null, "rm"), row("m-wt", null, "rm")];
  const store = setMember(setMember(two(), "rm", "A"), "rb", "B");
  assert.deepEqual(ids(sortRows(rows, store, keyOf)), ["m", "m-wt", "b"]);
});

test("sortRows: never crosses machines", () => {
  const rows = [row("lb"), row("la"), row("rb", "remote1"), row("ra", "remote1")];
  let store = two();
  for (const [id, machine, group] of [["lb", null, "B"], ["la", null, "A"], ["rb", "remote1", "B"], ["ra", "remote1", "A"]]) {
    store = setMember(store, keyOf(row(id, machine)), group);
  }
  assert.deepEqual(ids(sortRows(rows, store, keyOf)), ["la", "lb", "ra", "rb"]);
});

test("sortRows: rows with no git info sort as their space", () => {
  const rows = [row("x"), row("y", null, "ry")];
  const store = setMember(two(), keyOf(row("x")), "A");
  assert.deepEqual(ids(sortRows(rows, store, keyOf)), ["x", "y"]);
  assert.deepEqual(ids(sortRows(rows, EMPTY, keyOf)), ["x", "y"]);
});

test("sections: no groups give one section without a header", () => {
  const rows = [row("x"), row("y")];
  assert.deepEqual(sections(rows, EMPTY, keyOf, { local: true }), [{ group: null, rows, header: false }]);
});

test("sections: one per group, then No group; empty ones only when local", () => {
  const rows = [row("a1"), row("a2")];
  let store = two();
  for (const r of rows) store = setMember(store, keyOf(r), "A");
  const local = sections(rows, store, keyOf, { local: true });
  assert.deepEqual(local.map((s) => [s.group?.id ?? null, ids(s.rows), s.header]), [["A", ["a1", "a2"], true], ["B", [], true], [null, [], true]]);
  const remote = sections(rows, store, keyOf, { local: false });
  assert.deepEqual(remote.map((s) => [s.group?.id ?? null, ids(s.rows)]), [["A", ["a1", "a2"]]]);
});

test("checklist: one entry per key, in first-seen order", () => {
  const rows = [row("m", null, "rm"), row("m-wt", null, "rm"), row("s")];
  const list = checklist(rows, keyOf, (r) => `name-${r.w.id}`);
  assert.deepEqual(list, [{ key: "rm", name: "name-m" }, { key: JSON.stringify(["space", "s"]), name: "name-s" }]);
});

test("guardPaused: three flips within the window pause until the stamp changes", () => {
  assert.equal(FLIP_LIMIT, 3);
  assert.equal(FLIP_WINDOW, 60000);
  const guard = createGuard();
  const ask = (settled, now, stamp = "s1", machine = null) => guardPaused(guard, { machine, stamp, settled, now });
  assert.equal(ask(true, 0), false);
  assert.equal(ask(false, 1000), false);
  assert.equal(ask(true, 2000), false);
  assert.equal(ask(false, 3000), false);
  assert.equal(ask(true, 4000), false);
  assert.equal(ask(false, 5000), true);
  assert.equal(ask(true, 6000), true);
  assert.equal(ask(false, 7000), true);
  assert.equal(ask(false, 8000, "s2"), false);
});

test("guardPaused: flips spread over more than the window do not pause", () => {
  const guard = createGuard();
  const ask = (settled, now) => guardPaused(guard, { machine: null, stamp: "s", settled, now });
  for (const at of [0, 40000, 80000]) {
    ask(true, at);
    assert.equal(ask(false, at + 1), false);
  }
});

test("guardPaused: each machine keeps its own flips, and a first unsettled call is no flip", () => {
  const guard = createGuard();
  const ask = (machine, settled, now) => guardPaused(guard, { machine, stamp: "s", settled, now });
  assert.equal(ask(null, false, 0), false);
  for (const at of [1, 3]) {
    ask(null, true, at);
    ask(null, false, at + 1);
  }
  ask("remote1", true, 5);
  assert.equal(ask("remote1", false, 6), false);
  ask(null, true, 7);
  assert.equal(ask(null, false, 8), true);
  assert.equal(ask("remote1", false, 9), false);
});

test("groupMenu: the group popup rows, without moves past the edges", () => {
  const store = addGroup(two(), "C", "C");
  const ids = (id) => groupMenu(store, id).map((item) => item.id);
  assert.deepEqual(ids("A"), ["add", "rename", "down", "delete"]);
  assert.deepEqual(ids("B"), ["add", "rename", "up", "down", "delete"]);
  assert.deepEqual(ids("C"), ["add", "rename", "up", "delete"]);
  assert.deepEqual(groupMenu(store, "gone"), []);
  assert.deepEqual(groupMenu(store, "B").map((item) => item.label), ["Add spaces…", "Rename", "Move up", "Move down", "Delete group"]);
  assert.deepEqual(groupMenu(addGroup(EMPTY, "Only", "o"), "o").map((item) => item.id), ["add", "rename", "delete"]);
});

test("stickyKey: keeps the last repo key while git for the current folder is unknown", () => {
  const repo = JSON.stringify([null, "/home/test/example-repo/.git"]);
  const space = JSON.stringify(["space", "s1"]);
  assert.equal(stickyKey({ id: "s1" }, { repo }, undefined), repo);
  assert.equal(stickyKey({ id: "s1" }, undefined, repo), repo);
  assert.equal(stickyKey({ id: "s1" }, undefined, undefined), space);
  assert.equal(stickyKey({ id: "s1" }, null, repo), space);
});

test("guardStamp: changes with a membership key or the nesting, not with Herdr's order", () => {
  const store = two();
  const a = { w: { id: "a" }, g: null, tree: null };
  const b = { w: { id: "b" }, g: { repo: "rb" }, tree: null };
  const stamp = guardStamp(store, [a, b], keyOf);
  assert.equal(guardStamp(store, [b, a], keyOf), stamp);
  assert.notEqual(guardStamp(store, [a, { ...b, g: null }], keyOf), stamp);
  assert.notEqual(guardStamp(store, [a, { ...b, tree: "└─" }], keyOf), stamp);
  assert.notEqual(guardStamp(setMember(store, "rb", "A"), [a, b], keyOf), stamp);
});

test("viewportShrank: true only when the visible height drops by more than 1 px", () => {
  assert.equal(viewportShrank(400, 300), true);
  assert.equal(viewportShrank(400, 399.5), false);
  assert.equal(viewportShrank(400, 400), false);
  assert.equal(viewportShrank(300, 400), false);
  assert.equal(viewportShrank(undefined, 300), false);
  assert.equal(viewportShrank(0, 300), false);
});

test("allSpacesListed is true only when every machine layout is ready", () => {
  assert.equal(allSpacesListed([]), true);
  assert.equal(allSpacesListed([{ name: null, layout: "ready" }, { name: "box", layout: "ready" }]), true);
  assert.equal(allSpacesListed([{ name: null, layout: "ready" }, { name: "box", layout: "loading" }]), false);
  assert.equal(allSpacesListed([{ name: "box", layout: "unavailable" }]), false);
});

test("readOrder: unique strings, else an empty list", () => {
  for (const value of [null, undefined, "x", 5, {}]) assert.deepEqual(readOrder(value), []);
  assert.deepEqual(readOrder(["a", 5, "b", "a", "", null, "c"]), ["a", "b", "c"]);
});

test("sortRows: with a saved order, the rows of a group follow it, and unsaved rows come last in Herdr's order", () => {
  const rows = [row("a1", null, "r1"), row("a2", null, "r2"), row("a3", null, "r3"), row("a4", null, "r4"), row("x", null, "rx")];
  let store = two();
  for (const repo of ["r1", "r2", "r3", "r4"]) store = setMember(store, repo, "A");
  assert.deepEqual(ids(sortRows(rows, store, keyOf, ["r3", "rx", "r1"])), ["a3", "a1", "a2", "a4", "x"]);
  assert.deepEqual(ids(sortRows(rows, store, keyOf, [])), ["a1", "a2", "a3", "a4", "x"]);
});

test("sortRows: a saved order keeps the worktrees of a repo together, in Herdr's order", () => {
  const rows = [row("b", null, "rb"), row("m", null, "rm"), row("m-wt", null, "rm")];
  const store = setMember(setMember(two(), "rm", "A"), "rb", "A");
  assert.deepEqual(ids(sortRows(rows, store, keyOf, ["rm", "rb"])), ["m", "m-wt", "b"]);
});

test("sortRows: a saved order never moves a row out of its group or its machine", () => {
  const rows = [row("la", null, "ra"), row("lb", null, "rb"), row("rc", "remote1", "rc")];
  const store = setMember(setMember(two(), "ra", "A"), "rb", "B");
  assert.deepEqual(ids(sortRows(rows, store, keyOf, ["rc", "rb", "ra"])), ["la", "lb", "rc"]);
});

test("mergeOrder: the seen keys in Herdr's order, with kept unseen keys after the key that was before them", () => {
  const keep = (key) => key !== "gone";
  assert.deepEqual(mergeOrder([], ["b", "a", "b"], keep), ["b", "a"]);
  assert.deepEqual(mergeOrder(["a", "c", "d", "b"], ["b", "a"], keep), ["b", "a", "c", "d"]);
  assert.deepEqual(mergeOrder(["c", "a", "b"], ["b", "a"], keep), ["c", "b", "a"]);
  assert.deepEqual(mergeOrder(["a", "gone", "b"], ["a", "b"], keep), ["a", "b"]);
  assert.deepEqual(mergeOrder(["a", "gone", "c"], ["a"], keep), ["a", "c"]);
});

test("orderKeep: keeps unseen keys of a group, except closed spaces once all spaces are listed", () => {
  const space = (id) => JSON.stringify(["space", id]);
  const store = setMember(setMember(setMember(two(), "repo", "A"), space("s1"), "A"), space("s2"), "B");
  const all = orderKeep(store, new Set(["s1"]));
  assert.equal(all("repo"), true);
  assert.equal(all("other-repo"), false);
  assert.equal(all(space("s1")), true);
  assert.equal(all(space("s2")), false);
  assert.equal(orderKeep(store, null)(space("s2")), true);
});

test("restoreOver: when every space is listed with its git info and the order settled, or after RESTORE_MAX", () => {
  const look = { elapsed: 0, ready: true, known: true, settled: true };
  assert.equal(restoreOver(look), true);
  assert.equal(restoreOver({ ...look, ready: false }), false);
  assert.equal(restoreOver({ ...look, known: false }), false);
  assert.equal(restoreOver({ ...look, settled: false }), false);
  assert.equal(restoreOver({ elapsed: RESTORE_MAX, ready: false, known: false, settled: false }), true);
});
