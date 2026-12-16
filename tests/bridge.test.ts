import { test } from "node:test";
import assert from "node:assert/strict";
import type { TFile } from "obsidian";
import { reconcileFile, reconcileFiles } from "../src/bridge";
import type { Task } from "../src/model";
import { linkedId, newNote, readNote, updateNote } from "../src/notes-format";
import type { Entry } from "../src/sync";

const base: Task = {
  id: "a1", title: "计划", projectId: "p1", priority: 1, content: "旧描述",
  tags: [], startDate: "2026-12-12", dueDate: "", isAllDay: true,
  repeatFlag: "", timeZone: "Asia/Shanghai", status: 0,
};

// Only mock vault I/O. The actual YAML parser and concurrent-write guards
// exercise how the bridge and the on-disk representation work together.
function fixture(task?: Task) {
  const file = { path: "新目录/周计划.md" } as TFile;
  return {
    text: task ? newNote(task) + "私人记录" : "",
    writes: 0,
    onWrite: undefined as (() => void) | undefined,
    async locate(id: string) {
      return linkedId(this.text) === id ? file : null;
    },
    async read(_file: TFile, current: Task) {
      return readNote(this.text, current);
    },
    async write(_file: TFile, previous: Task, next: Task) {
      this.onWrite?.();
      this.text = updateNote(this.text, previous, next);
      this.writes++;
    },
  };
}

test("月历同步不会批量创建笔记，笔记被移除后不删除或修改任务", async () => {
  const fresh: Entry = { task: base, base };
  const removed: Entry = { ...fresh, written: base, path: "旧路径.md" };
  const files = fixture();
  await reconcileFiles([fresh, removed], files);
  assert.deepEqual(fresh, { task: base, base });
  assert.deepEqual(removed, { ...fresh, noteRemoved: true });
  assert.equal(files.text, "");
  assert.equal(files.writes, 0);
});

test("滴答创建期间文件及任务各自变化，正式 ID 写回时保留笔记编辑和新路径", async () => {
  const local = { ...base, id: "local-draft" };
  const saved = { ...base, priority: 5 };
  const entry: Entry = { task: saved, base: saved, written: local, path: "旧路径.md" };
  const files = fixture({ ...local, title: "笔记中的新标题" });
  await reconcileFile(entry, files);
  const merged = { ...saved, title: "笔记中的新标题" };
  assert.equal(entry.noteError, undefined);
  assert.equal(entry.path, "新目录/周计划.md");
  assert.deepEqual(entry.task, merged);
  assert.deepEqual(entry.written, merged);
  assert.deepEqual(entry.base, saved);
  assert.deepEqual(readNote(files.text, base), merged);
  assert.ok(files.text.endsWith("私人记录"));
  await reconcileFile(entry, files);
  assert.equal(files.writes, 1);
});

test("ID 已写入磁盘但上次本地记录尚未保存，从正式 ID 恢复", async () => {
  const entry: Entry = { task: base, base, written: { ...base, id: "local-previous" } };
  const files = fixture(base);
  await reconcileFile(entry, files);
  assert.deepEqual(entry.written, base);
  assert.equal(entry.path, "新目录/周计划.md");
  assert.equal(files.writes, 0);
});

test("首次发现已有绑定但属性不一致时等待用户选择，支持采用笔记或日历", async () => {
  const found = { ...base, title: "文件标题" };
  for (const useFile of [true, false]) {
    const entry: Entry = { task: base, base };
    const files = fixture(found);
    await reconcileFile(entry, files);
    assert.ok(entry.noteError);
    assert.deepEqual(entry.noteConflict, found);
    assert.equal(files.writes, 0);
    assert.equal(entry.written, undefined);
    await reconcileFile(entry, files, { observed: found, useFile });
    const chosen = useFile ? found : base;
    assert.equal(entry.noteError, undefined);
    assert.deepEqual(entry.task, chosen);
    assert.deepEqual(entry.written, chosen);
    assert.deepEqual(readNote(files.text, base), chosen);
  }
});

test("离线冲突只选择重叠字段，其他笔记和日历修改都保留", async () => {
  const fromNote = { ...base, title: "笔记标题", tags: ["紧急"] };
  const fromCalendar = { ...base, title: "日历标题", priority: 5 };
  for (const useFile of [true, false]) {
    const files = fixture(fromNote);
    const entry: Entry = { task: fromCalendar, base, written: base };
    await reconcileFile(entry, files);
    assert.deepEqual(entry.noteConflict, fromNote);
    assert.deepEqual(entry.task, fromCalendar);
    assert.equal(files.writes, 0);
    await reconcileFile(entry, files, { observed: fromNote, useFile });
    const chosen = { ...fromCalendar, title: useFile ? fromNote.title : fromCalendar.title, tags: fromNote.tags };
    assert.deepEqual(entry.task, chosen);
    assert.deepEqual(entry.written, chosen);
    assert.deepEqual(readNote(files.text, base), chosen);
    assert.equal(entry.noteError, undefined);
  }
});

test("打开冲突弹窗之后文件再次变更，拒绝应用过时选择", async () => {
  const first = { ...base, title: "旧标题" };
  const latest = { ...base, title: "新标题" };
  const entry: Entry = { task: base, base };
  const files = fixture(first);
  await reconcileFile(entry, files);
  files.text = newNote(latest);
  await reconcileFile(entry, files, { observed: first, useFile: false });
  assert.ok(entry.noteError);
  assert.equal(files.writes, 0);
  assert.deepEqual(readNote(files.text, base), latest);
});

test("写入期间笔记又有新编辑，失败重试应保留两次编辑和日历修改", async () => {
  const calendar = { ...base, title: "日历改标题" };
  const initial = { ...base, tags: ["笔记改标签"] };
  const later = { ...initial, content: "笔记再改描述" };
  const entry: Entry = { task: calendar, written: base, base };
  const files = fixture(initial);
  files.onWrite = () => { files.text = newNote(later); };
  await reconcileFile(entry, files);
  assert.ok(entry.noteError);
  assert.equal(files.writes, 0);
  files.onWrite = undefined;
  await reconcileFile(entry, files);
  const expected = { ...later, title: calendar.title };
  assert.deepEqual(readNote(files.text, base), expected);
  assert.deepEqual(entry.task, expected);
  assert.equal(entry.noteError, undefined);
});

test("正文模式双向更新描述与独立属性，多次读取无回写环", async () => {
  const files = fixture();
  const fromCalendar = { ...base, priority: 5 };
  const entry: Entry = { task: fromCalendar, base, written: base };
  files.text = newNote(base, "body") + "\n## 最新进展\n测试";
  await reconcileFile(entry, files);
  const merged = { ...fromCalendar, content: "旧描述\n## 最新进展\n测试" };
  assert.deepEqual(entry.task, merged);
  assert.deepEqual(readNote(files.text, base), merged);
  assert.equal(files.writes, 1);
  await reconcileFile(entry, files);
  assert.equal(files.writes, 1);
  const changed = { ...merged, content: "滴答修改\n\n- [ ] 继续" };
  entry.base = entry.task = changed;
  await reconcileFile(entry, files);
  assert.ok(files.text.endsWith(changed.content));
  assert.equal(files.writes, 2);
  files.text = files.text.slice(0, -changed.content.length);
  await reconcileFile(entry, files);
  assert.equal(entry.task.content, "");
  assert.equal(entry.noteError, undefined);
  assert.equal(files.writes, 2);
});

test("正文冲突等待选择，处理后不丢失其他独立编辑", async () => {
  for (const useFile of [false, true]) {
    const files = fixture();
    const local = { ...base, content: "笔记描述", tags: ["本地"] };
    const remote = { ...base, content: "云端描述", priority: 5 };
    const entry: Entry = { task: remote, base: remote, written: base };
    files.text = newNote(local, "body");
    await reconcileFile(entry, files);
    assert.deepEqual(entry.noteConflict, local);
    assert.equal(files.writes, 0);
    await reconcileFile(entry, files, { observed: local, useFile });
    const wanted = { ...remote, tags: local.tags, content: useFile ? local.content : remote.content };
    assert.equal(entry.noteError, undefined);
    assert.deepEqual(entry.task, wanted);
    assert.deepEqual(readNote(files.text, base), wanted);
  }
});

test("正文编辑不会恢复云端已经分配的父任务和检查项临时 ID", async () => {
  const files = fixture();
  const before = { ...base, parentId: "local-p", items: [{ id: "local-i", title: "子项", status: 0 }] };
  const remote = { ...base, parentId: "p", items: [{ id: "i", title: "子项", status: 0, sortOrder: 1 }] };
  const entry: Entry = { task: remote, base: remote, written: before };
  files.text = newNote(before, "body") + "补充";
  await reconcileFile(entry, files);
  assert.deepEqual(entry.task, { ...remote, content: "旧描述补充" });
  assert.equal(entry.noteError, undefined);
  assert.equal(files.writes, 0);
});
