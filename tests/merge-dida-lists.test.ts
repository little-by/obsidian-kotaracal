import assert from "node:assert/strict";
import { test } from "node:test";
import { draft } from "../src/merge";
import { prepareDidaMerge } from "../src/merge-dida-lists";
import type { Task } from "../src/model";
import { emptyState, pending, SyncEngine, type Entry, type State } from "../src/sync";

function entry(id: string, projectId = "a", parentId?: string, status = 0): Entry {
  const base = { ...draft(projectId, ""), id, title: id, parentId, status };
  return { task: { ...base }, base, path: id + ".md", written: { ...base } };
}
function fixture(): State {
  return {
    ...emptyState(), didaInbox: "inbox", defaultProject: "a", nativeEnabled: true, nativeProject: "b",
    projects: ["inbox", "a", "b"].map(id => ({ id, name: id })),
    entries: [entry("leaf", "a", "child", 2), entry("single", "b"), entry("child", "a", "root"),
      entry("root"), entry("other"), entry("dest", "inbox")],
  };
}

test("合并只调整选中来源中的任务，按树分组并保留基线、笔记、清单和今后的新建位置", () => {
  const state = fixture();
  const before = structuredClone(state);
  const next = prepareDidaMerge(state, ["a", "b"], "inbox");
  assert.deepEqual(state, before);
  assert.notEqual(next.entries, state.entries);
  assert.deepEqual(next, prepareDidaMerge(state, ["a", "b"], "inbox"));
  assert.deepEqual({ ...next, entries: [] }, { ...state, entries: [] });
  const [leaf, single, child, root, other, dest] = next.entries;
  assert.ok(leaf.moveGroup && single.moveGroup && other.moveGroup);
  assert.equal(leaf.moveGroup, root.moveGroup);
  assert.equal(child.moveGroup, root.moveGroup);
  assert.equal(new Set([root.moveGroup, single.moveGroup, other.moveGroup]).size, 3);
  assert.equal(dest, state.entries[5]);
  next.entries.slice(0, 5).forEach((item, i) => {
    const original = state.entries[i];
    assert.ok(pending(item));
    assert.deepEqual(item, { ...original, task: { ...original.task, projectId: "inbox" }, moveGroup: item.moveGroup });
  });
});

test("合并拒绝不可用的清单、冲突、未同步修改和不完整的任务组，不留下部分结果", () => {
  const state = fixture();
  for (const ids of [[], ["a", "a"], ["a", "inbox"], ["missing"], ["local:inbox"], ["dav:x"]]) {
    assert.throws(() => prepareDidaMerge(state, ids, "inbox"));
  }
  const invalid: ((s: State) => void)[] = [
    s => { delete s.didaInbox; }, s => { s.didaProjectIds = ["a", "inbox"]; },
    s => { s.didaProjectIds = ["a", "b"]; }, s => { s.didaDetachedIds = ["a"]; },
    s => { s.projects.push({ id: "a", name: "collision" }); },
    s => { delete s.entries[1].base; }, s => { s.entries[1].task.title = "pending"; },
    s => { s.entries[1].problem = { message: "review" }; }, s => { s.entries[1].moveGroup = "unfinished"; },
    s => { s.entries[1].verifyCreate = true; }, s => { s.entries[1].migratingFrom = "local:home"; },
    s => { s.entries[1].written!.projectId = "inbox"; },
    s => { s.entries[1].checkbox = { key: "k", path: "a.md", line: 1, last: { title: "t", date: "", done: false } }; },
    s => { s.entries.push(entry("single", "inbox")); }, s => { s.entries.push(entry("outside", "inbox", "child")); },
    s => { s.entries[5].base!.parentId = "root"; }, s => { s.entries[5].path = s.entries[1].path; },
    s => { s.entries[2] = entry("child", "a", "leaf"); }, s => { s.entries[2] = entry("child", "a", "unknown"); },
    s => { s.entries[2] = entry("child", "a", "single"); },
  ];
  for (const change of invalid) {
    const broken = fixture();
    change(broken);
    const before = structuredClone(broken);
    assert.throws(() => prepareDidaMerge(broken, ["a", "b"], "inbox"), String(change));
    assert.deepEqual(broken, before);
  }
});

function server(state: State, withHistory: boolean) {
  const cloud = new Map(state.entries.map(e => [e.task.id, structuredClone(e.base!)]));
  const moves: string[][] = [];
  const updates: Task[] = [];
  const forbidden = async (): Promise<never> => assert.fail("Unexpected write");
  const sync = (device: State) => new SyncEngine(device, {
    projects: async () => state.projects,
    completed: async () => withHistory ? structuredClone([...cloud.values()].filter(t => t.status === 2)) : [],
    tasks: async list => structuredClone([...cloud.values()].filter(t => t.projectId === list && !t.status)),
    get: async (list, id) => cloud.get(id)?.projectId === list ? structuredClone(cloud.get(id)!) : null,
    moveMany: async (from, to, ids) => {
      moves.push([from, to, ...ids]);
      return ids.map(id => {
        const item = cloud.get(id)!;
        assert.equal(item.projectId, from);
        const moved = { ...item, projectId: to };
        cloud.set(id, moved);
        return structuredClone(moved);
      });
    },
    update: async task => {
      assert.equal(cloud.get(task.id)?.projectId, task.projectId);
      updates.push(structuredClone(task));
      cloud.set(task.id, structuredClone(task));
      return structuredClone(task);
    },
    create: forbidden, complete: forbidden, move: forbidden,
  }, async () => {}).sync();
  return { cloud, moves, updates, sync };
}

test("同步引擎逐树移动，保留已完成子任务，不移动云端尚未缓存的新任务", async () => {
  const state = fixture();
  const { cloud, moves, updates, sync } = server(state, false);
  cloud.set("unseen", entry("unseen").base!);
  const next = prepareDidaMerge(state, ["a", "b"], "inbox");
  await sync(next);
  assert.deepEqual(updates, []);
  assert.deepEqual(moves, [["a", "inbox", "root", "child", "leaf"], ["b", "inbox", "single"], ["a", "inbox", "other"]]);
  assert.equal(cloud.get("leaf")?.status, 2);
  assert.equal(cloud.get("unseen")?.projectId, "a");
  assert.ok(next.entries.every(e => !e.moveGroup && !e.problem && !pending(e)));
  assert.equal(next.entries.length, 7);
});

test("设备 A 合并后，B 自动同步到新清单，在新位置提交离线修改，往返无重复", async () => {
  const original = fixture();
  const { cloud, moves, updates, sync } = server(original, true);
  const a = prepareDidaMerge(original, ["a", "b"], "inbox");
  const b = structuredClone(original);
  const edited = b.entries.find(e => e.task.id === "child")!;
  edited.task.content = "设备 B 离线填写的描述";
  const before = structuredClone(b);
  await sync(a);
  assert.deepEqual(b, before);
  await sync(b);
  assert.equal(edited.task.projectId, "inbox");
  assert.equal(edited.task.content, "设备 B 离线填写的描述");
  assert.equal(edited.path, "child.md");
  await sync(a);
  await sync(b);
  assert.equal(moves.length, 3);
  assert.deepEqual(updates.map(t => [t.id, t.projectId, t.content]), [["child", "inbox", "设备 B 离线填写的描述"]]);
  assert.equal(cloud.size, original.entries.length);
  for (const device of [a, b]) {
    assert.deepEqual(device.entries.map(e => e.task.id), original.entries.map(e => e.task.id));
    for (const e of device.entries) {
      assert.deepEqual(e.task, cloud.get(e.task.id));
      assert.equal(e.task.projectId, "inbox");
      assert.ok(!pending(e) && !e.problem && !e.moveGroup);
    }
  }
});
