import { test } from "node:test";
import assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import { parse } from "yaml";
import type { Task } from "../src/model";
import { bindNote, convertDescription, linkedId, newNote, readNote, updateLinks, updateNote, upgradeNotePrefix, usesNoteBody } from "../src/notes-format";
import { notePrefixHistory, validateNotePrefix } from "../src/note-keys";
import { noteId, TaskNotes } from "../src/notes";
import { buildLinks, clearLinks, refreshLinks } from "../src/note-links";
import { maintainLinks } from "../src/related-notes";
import { reconcileFile } from "../src/bridge";
import { emptyState, type Entry } from "../src/sync";

const task: Task = {
  id: "local-1", projectId: "p1", title: "写周报", content: "本周进度",
  startDate: "2026-12-14", dueDate: "2026-12-15", isAllDay: true,
  timeZone: "Asia/Hong_Kong", priority: 1, tags: ["本周"], status: 0, repeatFlag: "",
};

test("多行描述及特殊字符安全写入属性，正文不会进入任务字段", () => {
  const remote = {
    ...task, title: '标题: # "任务"', tags: ["yes", "123", "2026-01-01"],
    content: "进度\n---\nprivate: abc\n---\n*说明*\n",
  };
  const source = newNote(remote) + "# 个人内容\n---\nkotaracal-content: 我的私密记录\n";
  assert.deepEqual(readNote(source, task), remote);
  assert.equal(linkedId(source), task.id);
  assert.throws(() => readNote(source, { ...task, id: "other" }), /k-id/);
  const alias = '---\nkotaracal-id: local-1\nprivate: &secret 隐私\nkotaracal-content: *secret\n---\n';
  assert.throws(() => readNote(alias, task), /kotaracal-content/);
});

test("可编辑字段双向映射，缺失属性保留原值，清空值和未设置字段区分处理", () => {
  const note = [
    "---", "kotaracal-id: local-1", "kotaracal-title: 例会", "kotaracal-content:", "kotaracal-tags: [A, B]",
    "kotaracal-start: 2026-12-15T10:30", "kotaracal-due:", "kotaracal-status: 2", "kotaracal-priority: 5",
    "kotaracal-project: other", "kotaracal-repeat: changed", "kotaracal-timezone: UTC", "---",
  ].join("\n");
  assert.deepEqual(readNote(note, task), {
    ...task, title: "例会", content: "", tags: ["A", "B"], startDate: "2026-12-15T10:30",
    dueDate: "", isAllDay: false, status: 2, priority: 5,
  });
  assert.deepEqual(readNote("---\nkotaracal-id: local-1\n---", task), task);
});

test("属性格式和日期区间错误会暂停同步，不将个人内容误认为任务属性", () => {
  for (const field of [
    "kotaracal-status: 1", "kotaracal-priority: 4", "kotaracal-title:", "kotaracal-start: 2026-02-29",
    "kotaracal-start: 2027-01-01", "kotaracal-start: 2026-12-14T10:00", "kotaracal-tags: personal",
    "kotaracal-tags: [123]", "kotaracal-tags: [[秘密]]", "kotaracal-id: local-2",
  ]) {
    assert.throws(() => readNote(`---\nkotaracal-id: local-1\n${field}\n---`, task), Error, field);
  }
  assert.throws(() => readNote("私密记录\n" + newNote(task), task), /YAML/);
  assert.throws(() => readNote("---\nkotaracal-id: local-1\n", task), /YAML/);
});

test("远端分配正式 ID 时保持正文、其他 YAML 属性、注释、BOM 与换行符", () => {
  const body = "\r\n# 纪要\r\n\r\n---\r\n\r\n- [ ] 个人工作\r\n";
  const note = "\uFEFF" + newNote(task).replace("k-id:", "alias: 旧名称 # 原注释\nk-id:")
    .replace("k-status: 0", "k-status: 0 # 状态注释").replace(/\n/g, "\r\n") + body;
  const next = { ...task, id: "12345", projectId: "p2", status: 2, tags: ["alpha", "#tag"] };
  const updated = updateNote(note, task, next);
  assert.equal(linkedId(updated), next.id);
  assert.deepEqual(readNote(updated, next), next);
  assert.ok(updated.startsWith("\uFEFF---\r\n"));
  assert.ok(updated.endsWith(body));
  assert.ok(updated.includes("alias: 旧名称 # 原注释\r\n"));
  assert.ok(updated.includes("k-status: 2 # 状态注释\r\n"));
  assert.ok(updated.includes('k-project: "p2"'));
  assert.equal(updateNote(updated, task, next), updated);
});

test("并发编辑时不覆盖用户刚输入的字段，已与目标相同的值允许保留", () => {
  const next = { ...task, status: 2, title: "新标题" };
  const edit = newNote({ ...task, content: "另一个设备输入" });
  assert.throws(() => updateNote(edit, task, next), /k-content/);
  assert.throws(() => updateNote(newNote({ ...task, id: "new" }), task, next), /k-id/);
  const partial = newNote({ ...task, status: 2 });
  assert.deepEqual(readNote(updateNote(partial, task, next), task), next);
});

function fakeApp() {
  const notes = new Map<string, TFile & { source: string; cachedId?: string }>();
  const folders = new Set<string>();
  const tabs: { view: { file: TFile } }[] = [];
  function add(path: string, source: string, cachedId?: string) {
    assert.ok(!notes.has(path), "不得覆盖同名文件");
    const file = { path, extension: "md", source, cachedId } as TFile & { source: string; cachedId?: string };
    notes.set(path, file);
    return file;
  }
  const app = {
    metadataCache: {
      getFileCache: (file: TFile) => ({ frontmatter: { "k-id": notes.get(file.path)?.cachedId } }),
    },
    vault: {
      getMarkdownFiles: () => [...notes.values()],
      getFileByPath: (path: string) => notes.get(path) ?? null,
      getAbstractFileByPath: (path: string) => notes.get(path) ?? folders.has(path),
      getFolderByPath: (path: string) => folders.has(path),
      createFolder: (path: string) => folders.add(path),
      create: add,
      cachedRead: (file: TFile) => notes.get(file.path)?.source,
      read: (file: TFile) => notes.get(file.path)?.source,
      process: (file: TFile, transform: (text: string) => string) => {
        const note = notes.get(file.path)!;
        note.source = transform(note.source);
      },
    },
    workspace: {
      getLeavesOfType: () => tabs,
      getLeaf: () => ({ openFile: (file: TFile) => tabs.push({ view: { file } }) }),
      revealLeaf: () => {}, setActiveLeaf: () => {},
    },
  } as unknown as App;
  return { app, add, tabs, notes, folders };
}

function props(source: string) {
  return parse(source.split(/^---\r?$/m)[1]) as Record<string, unknown>;
}

test("任一分屏有未保存修改时不绑定、不回写任务或双链，保存后可重试", async () => {
  const { app, add, tabs, notes } = fakeApp();
  const store = new TaskNotes(app);
  const file = add("编辑中.md", "初稿");
  let buffer = "修改中的草稿";
  const source = (getValue: () => string) => ({ view: { file, getMode: () => "source", editor: { getValue } } });
  tabs.push(source(() => file.source), source(() => buffer));
  await assert.rejects(store.bind(file, task), /保存笔记再重试/);
  assert.equal(file.source, "初稿");
  file.source = buffer;
  await store.bind(file, task);
  const original = file.source;
  buffer = original + "\n尚未保存";
  const next = { ...task, title: "其他设备改名" };
  await assert.rejects(store.write(file, task, next), /保存笔记再重试/);
  await assert.rejects(store.writeLinks(file, task.id, { children: ["[[子任务]]"] }), /保存笔记再重试/);
  await assert.rejects(store.switchMode(file, task, "body", "task", await store.description(file, task)), /保存笔记再重试/);
  assert.equal(notes.size, 1, "切换中止前也不应生成备份文件");
  assert.equal(file.source, original);
  file.source = "\uFEFF" + buffer.replace(/\n/g, "\r\n");
  await store.write(file, task, next);
  assert.equal((await store.read(file, next)).title, next.title);
  assert.ok(file.source.endsWith("尚未保存"));
});

test("切换描述来源时，备份完成后再次检查编辑器的内容", async () => {
  const { app, add, tabs } = fakeApp();
  const store = new TaskNotes(app);
  const original = newNote(task) + "本地正文";
  const file = add("切换.md", original);
  let text = original;
  const view = { file, getMode: () => "source", editor: { getValue: () => text } };
  tabs.push({ view });
  const create = app.vault.create;
  app.vault.create = async (...args) => {
    text += "新编辑";
    return create(...args);
  };
  await assert.rejects(store.switchMode(file, task, "body", "task", await store.description(file, task)), /保存笔记再重试/);
  assert.equal(file.source, original);
});

test("New task properties are independent of a task's remote identity", () => {
  for (const projectId of ["local:inbox", "dav:work", "inbox"]) {
    const record = { ...task, projectId };
    for (const source of [newNote(record), newNote(record, "body"), bindNote("Local body", record)]) {
      const fields = props(source);
      assert.equal(fields["k-id"], record.id);
      assert.equal(fields["k-project"], projectId);
      assert.ok(Object.keys(fields).every(k => k.startsWith("k-")));
      assert.deepEqual(readNote(source, record), record);
      assert.equal(usesNoteBody(source), fields["k-description-mode"] === "body");
    }
  }
  for (const prefix of ["dida", "kotaracal"]) {
    assert.throws(() => bindNote(`- [ ] Keep separate <!-- ${prefix}-task:abc -->`, task), /原生任务/);
    assert.throws(() => bindNote(`---\n${prefix}-id: x\n---\n`, task), /检查关联/);
  }
});

test("Existing task notes preserve their original property set and private body across edits", async () => {
  const { app, add } = fakeApp();
  const localBody = "My private note\n\n---\nkotaracal-title: Markdown, not frontmatter\n";
  const old = newNote(task).replace(/^k-/gm, "dida-")
    .replace("dida-id:", "custom: keep # personal\ndida-id:") + localBody;
  const file = add("Kept.md", old);
  app.metadataCache.getFileCache = () => ({ frontmatter: { "dida-id": task.id } });
  const notes = new TaskNotes(app);
  assert.equal(noteId(app, file), task.id);
  assert.equal(await notes.ensure(task, "Leaves"), file);
  const entry: Entry = { task, written: task };
  await reconcileFile(entry, notes);
  assert.equal(entry.path, file.path);
  assert.equal(entry.noteError, undefined);
  assert.equal(file.source, old);
  assert.equal(updateNote(old, task, task), old);
  assert.equal(usesNoteBody(old), false);
  assert.equal((await notes.description(file, task)).contentKey, "dida-content");
  const next = { ...task, id: "server-id", title: "Renamed", content: "Summary" };
  await notes.write(file, task, next);
  assert.equal(linkedId(file.source), next.id);
  assert.equal(await notes.locate(next.id), file);
  assert.equal(props(file.source)["dida-content"], "Summary");
  assert.match(file.source, /# personal/);
  assert.ok(file.source.endsWith(localBody));
  assert.deepEqual(await notes.read(file, next), next);
  await notes.writeLinks(file, next.id, { parent: "[[Parent]]", children: ["[[Child]]"] });
  assert.equal(props(file.source)["dida-parent"], "[[Parent]]");
  assert.deepEqual(props(file.source)["dida-children"], ["[[Child]]"]);
  await notes.writeLinks(file, next.id, { children: [] });
  assert.equal(props(file.source)["dida-parent"], undefined);
  assert.equal(props(file.source)["dida-children"], undefined);
  const converted = convertDescription(file.source, next, "body", "task");
  assert.ok(converted.backup.endsWith(localBody));
  assert.equal(usesNoteBody(converted.source), true);
  assert.equal(props(converted.source)["dida-description-mode"], "body");
  assert.equal(props(converted.source)["dida-content"], undefined);
  const edited = converted.source + "!";
  assert.equal(readNote(edited, next).content, "Summary!");
  const restored = convertDescription(edited, { ...next, content: "Summary!" }, "property", "body").source;
  assert.equal(props(restored)["dida-content"], "Summary!");
  assert.doesNotMatch(restored, /^k-/m);
});

test("Custom prefixes are vault-local and changing the default does not re-key existing notes", async () => {
  assert.equal(validateNotePrefix(" 计划 "), "计划-");
  assert.equal(validateNotePrefix("kc2_"), "kc2_");
  for (const invalid of ["", "_", "--", " - ", "a b", "k:", "x\ny", "#x", "../"]) {
    assert.throws(() => validateNotePrefix(invalid));
  }
  const { app, add, notes } = fakeApp();
  const options = { notePrefix: "计划-", notePrefixHistory: ["kc2_", "k-", "dida-", "kotaracal-"] };
  const next = { notePrefix: "work-", notePrefixHistory: notePrefixHistory(options, "work-") };
  assert.deepEqual(next.notePrefixHistory, ["计划-", "kc2_"]);
  assert.deepEqual(notePrefixHistory(next, "计划-"), ["work-", "kc2_"]);
  const file = add("Existing.md", "PRIVATE");
  const initial = new TaskNotes(app, options);
  await initial.bind(file, task);
  assert.equal(props(file.source)["计划-id"], task.id);
  app.metadataCache.getFileCache = () => ({ frontmatter: { "计划-id": task.id } });
  const store = new TaskNotes(app, next);
  assert.equal(noteId(app, file, next), task.id);
  assert.equal(noteId(app, file), undefined);
  assert.equal(await store.ensure(task, "Notes"), file);
  assert.equal((await store.description(file, task)).contentKey, "计划-content");
  await store.writeLinks(file, task.id, { parent: "[[Parent]]", children: [] });
  assert.equal(props(file.source)["计划-parent"], "[[Parent]]");
  await store.writeLinks(file, task.id, { children: [] });
  assert.equal(props(file.source)["计划-parent"], undefined);
  const edited = { ...task, priority: 5 };
  await store.write(file, task, edited);
  assert.equal(props(file.source)["计划-priority"], 5);
  assert.ok(file.source.endsWith("PRIVATE"));
  assert.doesNotMatch(file.source, /^work-/m);
  const other = await store.ensure({ ...task, id: "other" }, "Notes");
  assert.equal(props(notes.get(other.path)!.source)["work-id"], "other");
  assert.throws(() => readNote(file.source.replace("计划-id:", "work-title: other\n计划-id:"), task, next), /work-.*计划-/);
  assert.throws(() => bindNote("---\nkc2_id: occupied\n---\n", task, next), /kc2_/);
});

test("Migration edits only the top-level task keys, preserving comments, quotes, CRLF, links and Markdown", () => {
  for (const old of ["kotaracal-", "kotarcal-"]) {
    const source = (prefix: string) => [
      "\uFEFF---", "# kotaracal-id: abc", `"${prefix}id": "local-1" # ID`, `'${prefix}title': Draft`,
      `${prefix}parent: "[[Team]]"`, `${prefix}children: ["[[Notes]]"]`, `${prefix}description-mode: body`,
      `${old}other: keep`, `nested: {${old}title: keep}`, "personal: |", `  ${old}id: inside a block string`,
      "---", "---", `${old}id: inside Markdown`, "- [ ] private", "",
    ].join("\r\n");
    const converted = upgradeNotePrefix(source(old))!;
    assert.equal(converted.id, task.id);
    assert.equal(converted.source, source("k-"));
    assert.deepEqual(readNote(converted.source, task), readNote(source(old), task));
    assert.equal(upgradeNotePrefix(converted.source), undefined);
    const flow = `---\n{${old}id: id, "${old}content": "Summary"}\n---\n`;
    assert.equal(upgradeNotePrefix(flow)!.source, flow.replaceAll(old, "k-"));
  }
});

test("Mixed namespaces block both candidate IDs, body consent and writes without duplicating a file", async () => {
  for (const key of ["id", "title", "description-mode", "content", "parent", "children", "timezone"]) {
    const mixed = newNote(task).replace("k-id:", `dida-${key}: other\nk-id:`);
    for (const action of [
      () => linkedId(mixed), () => usesNoteBody(mixed), () => readNote(mixed, task),
      () => updateNote(mixed, task, { ...task, title: "New" }),
      () => updateLinks(mixed, task.id, { children: [] }),
      () => convertDescription(mixed, task, "body", "task"),
    ]) assert.throws(action, /k-.*dida-/);
  }
  const { app, add, notes } = fakeApp();
  const source = newNote(task).replace("k-id:", "dida-id: other\nk-id:");
  const file = add("Mixed.md", source);
  app.metadataCache.getFileCache = () => ({ frontmatter: { "dida-id": "other", "k-id": task.id } });
  assert.equal(noteId(app, file), undefined);
  const store = new TaskNotes(app);
  for (const id of [task.id, "other"]) {
    await assert.rejects(store.ensure({ ...task, id }, "Other"), /k-.*dida-/);
  }
  assert.equal(notes.size, 1);
  assert.equal(file.source, source);
});

test("An existing ID under either key participates in duplicate checks", async () => {
  const { app, add } = fakeApp();
  const current = add("Current.md", newNote(task));
  const alternate = add("Alternate.md", newNote(task).replace(/^k-/gm, "dida-"));
  app.metadataCache.getFileCache = file => ({ frontmatter: { [file === current ? "k-id" : "dida-id"]: task.id } });
  const store = new TaskNotes(app);
  await assert.rejects(store.ensure(task, ""), /重复/);
  const snapshot = await store.description(alternate, task);
  alternate.source = current.source;
  await assert.rejects(store.switchMode(alternate, task, "body", "task", snapshot), /重新核对/);
  assert.equal(alternate.source, current.source);
});

test("自动补齐仅限直系，不递归建库，手动删除过的文件不在后续刷新时复活", async () => {
  const { app, notes, tabs } = fakeApp();
  const store = new TaskNotes(app);
  const state = emptyState();
  const parent = await store.open(task, state.folder);
  const child: Entry = { task: { ...task, id: "child", title: "子任务", parentId: task.id } };
  const grandchild: Entry = { task: { ...task, id: "sub", title: "孙任务", parentId: "child" } };
  state.entries = [{ task, path: parent.path, written: task }, child, grandchild];
  await maintainLinks(state, store);
  await maintainLinks(state, new TaskNotes(app));
  assert.ok(child.path && child.linkOnly);
  assert.equal(grandchild.path, undefined);
  assert.equal(notes.size, 2);
  assert.equal(tabs.length, 1);
  const file = notes.get(child.path)!;
  assert.equal(props(file.source)["k-parent"], "[[滴答任务/写周报|写周报]]");
  notes.delete(file.path);
  await assert.rejects(store.reveal(file), /移除/);
  await reconcileFile(child, store);
  assert.ok(child.noteRemoved);
  await maintainLinks(state, new TaskNotes(app));
  assert.equal(notes.size, 1);
  assert.equal(props(notes.get(parent.path)!.source)["k-children"], undefined);
});

test("手动关联子任务后可按需补齐父任务，关闭自动创建时仅维护已有文件的链接", async () => {
  const { app, add, notes } = fakeApp();
  const state = emptyState();
  const child = { ...task, id: "child", title: "起草", parentId: task.id };
  const other = { ...child, id: "another", title: "校对" };
  const original = add("我的文档.md", "本地笔记");
  const store = new TaskNotes(app);
  await store.bind(original, child);
  state.entries = [{ task }, { task: child, path: original.path, written: child }, { task: other }];
  state.autoLinkNotes = false;
  await maintainLinks(state, store);
  assert.equal(notes.size, 1);
  state.autoLinkNotes = true;
  await maintainLinks(state, store);
  const parent = state.entries[0];
  assert.ok(parent.path && parent.linkOnly);
  assert.equal(notes.size, 2);
  assert.equal(props(original.source)["k-parent"], "[[滴答任务/写周报|写周报]]");
  state.autoLinkNotes = false;
  parent.task = { ...parent.task, title: "完成周报" };
  await maintainLinks(state, store);
  assert.equal(props(original.source)["k-parent"], "[[滴答任务/写周报|完成周报]]");
  assert.ok(original.source.endsWith("本地笔记"));
  assert.equal(state.entries[2].path, undefined);
});

test("父子双链按独立任务和真实文件路径写入属性，跨层不串联，也不批量打开标签页", async () => {
  const { app, add, notes, tabs } = fakeApp();
  const store = new TaskNotes(app);
  const parent = { ...task, items: [{ id: "check", title: "检查项", status: 0 }] };
  const child = { ...task, id: "child", title: "文稿", parentId: task.id };
  const sibling = { ...child, id: "sibling", status: 2 };
  const sub = { ...child, id: "sub", title: "复核", parentId: child.id };
  const privateNote = add("项目/复核.md", "只保留本地的 [[笔记]]");
  await store.bind(privateNote, sub);
  const entries: Entry[] = [];
  for (const item of [parent, child, sibling, sub]) {
    const file = item === parent ? await store.open(item, "任务") : await store.ensure(item, "任务");
    entries.push({ task: item, path: file.path });
  }
  await refreshLinks(entries, store);
  assert.equal(tabs.length, 1);
  assert.equal(notes.size, 4);
  const [a, b, c, d] = entries.map(e => notes.get(e.path!)!.source);
  assert.deepEqual(props(a)["k-children"], ["[[任务/文稿|文稿]]", "[[任务/文稿 (2)|文稿]]"]);
  assert.equal(props(b)["k-parent"], "[[任务/写周报|写周报]]");
  assert.equal(props(c)["k-parent"], props(b)["k-parent"]);
  assert.deepEqual(props(b)["k-children"], ["[[项目/复核|复核]]"]);
  assert.equal(props(d)["k-parent"], "[[任务/文稿|文稿]]");
  assert.equal(props(d)["k-children"], undefined);
  assert.ok(d.endsWith("只保留本地的 [[笔记]]"));
  entries.forEach(entry => assert.deepEqual(readNote(notes.get(entry.path!)!.source, entry.task), entry.task));
  app.vault.process = async () => { throw new Error("不应重复写入"); };
  await refreshLinks(entries, new TaskNotes(app));
});

test("父子改名、移动、调整层级与删除后更新双链，不重建已删除的文件", async () => {
  const { app, add, notes } = fakeApp();
  const child = { ...task, id: "child", parentId: task.id, title: "初稿" };
  const other = { ...task, id: "other", title: "第二周" };
  const entries: Entry[] = [task, child, other].map(t =>
    ({ task: t, path: add(t.title + ".md", newNote(t, "body"), t.id).path }));
  const parentFile = notes.get(entries[0].path!)!;
  const childFile = notes.get(entries[1].path!)!;
  const otherFile = notes.get(entries[2].path!)!;
  const refresh = () => refreshLinks(entries, new TaskNotes(app));
  await refresh();
  entries[1].noteError = "笔记待核对";
  const linked = [parentFile.source, childFile.source];
  await refresh();
  assert.deepEqual([parentFile.source, childFile.source], linked);
  delete entries[1].noteError;
  notes.delete(childFile.path);
  const unrelated = add(childFile.path, "同名的私人笔记");
  childFile.path = "移动后/文稿.md";
  notes.set(childFile.path, childFile);
  entries[1].task = { ...child, title: "[新版] | 大纲" };
  await refresh();
  assert.deepEqual(props(parentFile.source)["k-children"], ["[[移动后/文稿|［新版］ ｜ 大纲]]"]);
  assert.equal(unrelated.source, "同名的私人笔记");
  entries[1].task.parentId = other.id;
  await refresh();
  assert.equal(props(parentFile.source)["k-children"], undefined);
  assert.equal(props(childFile.source)["k-parent"], "[[第二周|第二周]]");
  assert.deepEqual(props(otherFile.source)["k-children"], ["[[移动后/文稿|［新版］ ｜ 大纲]]"]);
  notes.delete(otherFile.path);
  await refresh();
  assert.equal(props(childFile.source)["k-parent"], undefined);
  assert.equal(notes.size, 3);
  entries[1].task.parentId = task.id;
  await refresh();
  const removed = entries.splice(1, 1)[0];
  await clearLinks(removed, new TaskNotes(app));
  await refresh();
  assert.equal(props(parentFile.source)["k-children"], undefined);
  assert.equal(props(childFile.source)["k-parent"], undefined);
  assert.equal(linkedId(childFile.source), child.id);
  assert.ok(childFile.source.endsWith(task.content));
});

test("双链不会改动私人字段、注释和正文，属性同步也不清除双链", () => {
  const source = "\uFEFF" + newNote(task, "body").replace("k-id:", "aliases: [旧名称] # 说明\nk-id:")
    .replaceAll("\n", "\r\n") + "\r\n---\r\n[[个人记录]]\r\n";
  const links = { parent: "[[上级任务]]", children: ["[[A|项目]]", "[[B|任务]]"] };
  const next = updateLinks(source, task.id, links);
  assert.equal(updateLinks(next, task.id, links), next);
  assert.ok(next.startsWith("\uFEFF---\r\n"));
  assert.match(next, /# 说明/);
  assert.ok(next.endsWith("---\r\n本周进度\r\n---\r\n[[个人记录]]\r\n"));
  assert.doesNotMatch(next, /(?<!\r)\n/);
  const actual = readNote(next, task);
  assert.equal(actual.content, "本周进度\n---\n[[个人记录]]\n");
  const uploaded = { ...actual, id: "new-id", title: "新标题", content: "远端描述" };
  const saved = updateNote(next, actual, uploaded);
  assert.match(saved, /k-parent:/);
  assert.match(saved, /k-children:/);
  assert.deepEqual(readNote(saved, uploaded), uploaded);
  assert.throws(() => updateLinks(saved, task.id, links), /关联/);
  assert.throws(() => updateLinks(source.replace("k-id:", "k-parent: 私人字段\r\nk-id:"), task.id, links), /未覆盖/);
});

test("冲突、重复关联、非法层级和并发更换文件时不误写双链", async () => {
  const { app, add, notes } = fakeApp();
  const child = { ...task, id: "child", parentId: task.id };
  const parentFile = add("父.md", newNote(task), task.id);
  const childFile = add("子.md", newNote(child), child.id);
  const entries: Entry[] = [{ task, path: parentFile.path }, { task: child, path: childFile.path }];
  const paths = new Map(entries.map(e => [e.task.id, e.path!]));
  for (const invalid of [{ ...child, projectId: "other" }, { ...child, parentId: child.id }]) {
    const links = buildLinks([task, invalid], paths);
    assert.deepEqual(links.get(task.id), { children: [] });
    assert.equal(links.get(child.id)!.parent, undefined);
  }
  entries[1].noteError = "正在核对笔记";
  await refreshLinks(entries, new TaskNotes(app));
  assert.equal(childFile.source, newNote(child));
  delete entries[1].noteError;
  const duplicate = add("子副本.md", newNote(child), child.id);
  await assert.rejects(refreshLinks(entries, new TaskNotes(app)), /重复/);
  assert.equal(childFile.source, newNote(child));
  assert.equal(duplicate.source, newNote(child));
  notes.delete(duplicate.path);
  const run = app.vault.process;
  app.vault.process = async (file, transform) => {
    if (file === childFile) {
      notes.delete(file.path);
      add(file.path, "替身文件");
    }
    return run(file, transform);
  };
  await assert.rejects(refreshLinks(entries, new TaskNotes(app)), /替换/);
  assert.equal(notes.get(childFile.path)?.source, "替身文件");
});

test("写双链期间保留新输入的正文，关联 ID 改动后立即停止", async () => {
  const { app, add } = fakeApp();
  const file = add("周报.md", newNote(task, "body"), task.id);
  const store = new TaskNotes(app);
  const run = app.vault.process;
  app.vault.process = async (file, transform) =>
    run(file, value => transform(value + "\n刚刚输入的内容"));
  await store.writeLinks(file, task.id, { children: ["[[任务/一]]"] });
  assert.ok(file.source.endsWith("本周进度\n刚刚输入的内容"));
  const before = file.source;
  app.vault.process = async (file, transform) =>
    run(file, value => transform(value.replace(task.id, "another")));
  await assert.rejects(store.writeLinks(file, task.id, { children: [] }), /关联/);
  assert.equal(file.source, before);
});

test("按需建文件和文件夹，同名避让，元数据未刷新也能重用已打开的笔记", async () => {
  const { app, add, tabs, notes, folders } = fakeApp();
  const personal = add("私人/工作/写周报.md", "旧记录");
  const file = await new TaskNotes(app).open(task, "私人/工作");
  assert.equal(file.path, "私人/工作/写周报 (2).md");
  assert.deepEqual([...folders], ["私人", "私人/工作"]);
  const lookup = new TaskNotes(app);
  assert.equal(await lookup.open(task, "新目录", file.path), file);
  assert.equal(tabs.length, 1);
  assert.equal(notes.size, 2);
  assert.equal(personal.source, "旧记录");
  const saved = { ...task, id: "server-1", priority: 5 };
  await lookup.write(file, task, saved);
  assert.deepEqual(await lookup.read(file, saved), saved);
  assert.equal(await lookup.locate(saved.id), file);
});

test("支持移动重命名，重复 ID 有明确错误，旧路径的其他笔记不受影响", async () => {
  const { app, add, notes } = fakeApp();
  const old = add("原路径.md", "其他记录");
  const moved = add("移动/改名.md", newNote(task) + "我的正文", task.id);
  assert.equal(noteId(app, moved), task.id);
  assert.equal(await new TaskNotes(app).open(task, "", old.path), moved);
  assert.ok(moved.source.endsWith("我的正文"));
  add("副本.md", newNote(task), task.id);
  await assert.rejects(new TaskNotes(app).open(task, "", moved.path), /重复.*改名.*副本/);
  assert.equal(notes.size, 3);
  assert.equal(old.source, "其他记录");
});

test("屏蔽不合法文件夹、路径跳转与 Windows 保留文件名", async () => {
  const { app, notes } = fakeApp();
  const lookup = new TaskNotes(app);
  for (const folder of ["/absolute", "\\server", "../上级", ".obsidian/plugins", "盘符:/目录", "a/../b", "a\u001fb", "a\u007fb"]) {
    await assert.rejects(lookup.open(task, folder), /文件夹/);
  }
  const file = await lookup.open({ ...task, title: "../CON:*?" }, "任务");
  assert.equal(file.path, "任务/_CON.md");
  const safe = await lookup.open({ ...task, id: "second", title: "甲[\u0000乙]\u007f丙" }, "任务");
  assert.equal(safe.path, "任务/甲 乙 丙.md");
  assert.equal(notes.size, 2);
});

test("显式绑定无属性、空属性、带 BOM 或 CRLF 的原笔记，完整保留正文", async () => {
  for (const front of ["", "---\r\n---\r\n", "---\r\n# 留下注释\r\n---\r\n"]) {
    const { app, add } = fakeApp();
    const body = "# 项目记录\r\n\r\n---\r\nkotaracal-content: 正文中的文字\r\n";
    const file = add("已有笔记.md", "\uFEFF" + front + body);
    const notes = new TaskNotes(app);
    await notes.bind(file, task);
    assert.equal(await notes.locate(task.id), file);
    assert.ok(file.source.startsWith("\uFEFF---\r\n"));
    assert.ok(file.source.endsWith("---\r\n" + body));
    assert.doesNotMatch(file.source, /(?<!\r)\n/);
    if (front.includes("#")) assert.match(file.source, /# 留下注释/);
    assert.deepEqual(await notes.read(file, task), task);
    for (const match of newNote(task).matchAll(/^k-[a-z]+:/gm)) assert.ok(file.source.includes(match[0]));
  }
});

test("绑定时保留原始属性和注释，已绑定的笔记可经日历重用", async () => {
  const { app, add, notes } = fakeApp();
  const original = "---\n# 保留\naliases: [甲, 乙] # 不改动\n记录: |\n  多行\n  文本\n";
  const file = add("已整理.md", original + "---\n正文");
  const lookup = new TaskNotes(app);
  await lookup.bind(file, task);
  assert.ok(file.source.startsWith(original));
  assert.ok(file.source.endsWith("---\n正文"));
  assert.equal(await lookup.open(task, "新目录"), file);
  assert.equal(notes.size, 1);
  const another = add("其他.md", "正文");
  await assert.rejects(lookup.bind(another, task), /已关联/);
  assert.equal(another.source, "正文");
});

test("行内映射、空映射与缩进属性也能添加任务", async () => {
  for (const yaml of ["{}", "{aliases: [甲, 乙]} # 注释", "  alias: 原名 # 注释"]) {
    const { app, add } = fakeApp();
    const file = add("笔记.md", `---\n${yaml}\n---\n正文`);
    const notes = new TaskNotes(app);
    await notes.bind(file, task);
    assert.deepEqual(await notes.read(file, task), task);
    assert.ok(file.source.endsWith("---\n正文"));
    if (yaml.includes("#")) assert.match(file.source, /# 注释/);
  }
});

test("绑定拒绝已有任务属性、错误 YAML 或已有关联的任务，不改写任何笔记", async () => {
  const { app, add } = fakeApp();
  const file = add("目标.md", "");
  const notes = new TaskNotes(app);
  for (const bad of [
    'kotaracal-id: old', '"dida-custom": 未知', "Dida-title: 标题", "existing: {kotaracal-priority: 0}",
    "tags: [未闭合", "title: 一\ntitle: 二", "title: *unknown", "- 数组",
  ]) {
    const original = `---\n${bad}\n---\n我的正文`;
    file.source = original;
    await assert.rejects(notes.bind(file, task), /kotaracal-|dida-|YAML/);
    assert.equal(file.source, original);
  }
  file.source = "---\n未关闭 YAML";
  await assert.rejects(notes.bind(file, task), /YAML/);
  assert.equal(file.source, "---\n未关闭 YAML");
  file.source = "我的正文";
  const linked = add("其他任务.md", newNote(task), task.id);
  await assert.rejects(new TaskNotes(app).bind(file, task), /已关联到 其他任务.md/);
  assert.equal(file.source, "我的正文");
  assert.equal(linked.source, newNote(task));
});

test("新建笔记默认使用正文，旧版及手动绑定的属性模式不自动上传正文", async () => {
  for (const mode of [undefined, "body", "property"] as const) {
    const { app, notes } = fakeApp();
    const store = new TaskNotes(app);
    const created = await store.open(task, "", undefined, mode);
    const note = notes.get(created.path)!;
    const snapshot = await store.description(created, task);
    assert.equal(snapshot.mode, mode ?? "body");
    assert.equal(snapshot.content, task.content);
    if (mode !== "property") {
      assert.match(note.source, /k-description-mode: "body"/);
      assert.doesNotMatch(note.source, /^k-content:/m);
      assert.equal(snapshot.body, task.content);
      note.source += "\n- [ ] 复核";
      assert.equal((await store.read(created, task)).content, "本周进度\n- [ ] 复核");
    } else {
      note.source += "正文保密";
      assert.deepEqual(await store.read(created, task), task);
    }
    await store.open(task, "", created.path, mode === "property" ? "body" : "property");
    assert.equal((await store.description(created, task)).mode, mode ?? "body");
  }
});

test("多行正文双向同步，保留原始 YAML、注释、CRLF 和 Markdown 中的分隔线", () => {
  const initial = "\uFEFF" + newNote(task, "body").replace("k-id:", "alias: 旧名称 # 注释\nk-id:")
    .replace(/\n/g, "\r\n");
  const content = "# 新描述\n\n---\nkotaracal-content: 这只是正文\n---\n\n- [ ] 一  \n二\n";
  const updated = updateNote(initial, task, { ...task, content });
  assert.equal(updated, initial.slice(0, -task.content.length) + content.replace(/\n/g, "\r\n"));
  assert.deepEqual(readNote(updated, task), { ...task, content });
  assert.equal(updateNote(updated, task, { ...task, content }), updated);
  const cleared = updateNote(updated, { ...task, content }, { ...task, content: "" });
  assert.ok(cleared.endsWith("---\r\n"));
  assert.equal(readNote(cleared, task).content, "");
  assert.equal(readNote(cleared + "  \r\n", task).content, "");
  assert.equal(readNote(cleared + "  缩进内容  \r\n", task).content, "  缩进内容  \n");
  const withoutClosingNewline = cleared.slice(0, -2);
  const filled = updateNote(withoutClosingNewline, { ...task, content: "" }, task);
  assert.equal(filled, initial);
});

test("正文被同时编辑时保护用户输入，明确拒绝模棱两可的描述来源", () => {
  const local = newNote(task, "body") + "刚刚修改";
  assert.throws(() => updateNote(local, task, { ...task, content: "滴答更新" }), /正文已变更/);
  const invalidMode = local.replace('k-description-mode: "body"', "k-description-mode: unknown");
  const duplicate = local.replace("k-id:", "k-content: 旧描述\nk-id:");
  for (const invalid of [invalidMode, duplicate]) {
    assert.throws(() => readNote(invalid, task), /描述来源/);
    assert.throws(() => updateNote(invalid, task, task), /描述来源/);
  }
});

test("切换到正文模式时可明确采用原正文，切回属性模式后正文独立", async () => {
  const { app, add, notes } = fakeApp();
  const store = new TaskNotes(app);
  const file = add("历史笔记.md", "---\naliases: [历史] # 原注释\n---\n历史正文\n\n# 进展\n");
  await store.bind(file, task);
  const snapshot = await store.description(file, task);
  assert.deepEqual(snapshot, { mode: "property", contentKey: "k-content", content: task.content, body: "历史正文\n\n# 进展\n" });
  const result = await store.switchMode(file, task, "body", "body", snapshot);
  assert.equal(result.content, snapshot.body);
  assert.ok(file.source.endsWith(snapshot.body));
  assert.match(file.source, /# 原注释/);
  assert.equal(notes.size, 1);
  const reverse = await store.switchMode(file, result, "property", "task", await store.description(file, result));
  assert.deepEqual(reverse, result);
  file.source += "不上传";
  assert.deepEqual(await store.read(file, result), result);
  await store.write(file, result, task);
  assert.deepEqual(await store.read(file, task), task);
  assert.ok(file.source.endsWith(snapshot.body + "不上传"));
});

test("用任务描述替换已有非空正文前安全备份，无重名覆盖或双重关联", async () => {
  for (const body of ["原始手写正文\r\n", "---\r\nkotaracal-id: other\r\n---\r\n原始内容"]) {
    const { app, add, notes } = fakeApp();
    const store = new TaskNotes(app);
    const file = add("项目/进度.md", "---\r\naliases: [历史]\r\n---\r\n" + body);
    const occupied = add("项目/进度（切换前正文）.md", "已有备份");
    await store.bind(file, task);
    const result = await store.switchMode(file, task, "body", "task", await store.description(file, task));
    assert.deepEqual(result, task);
    assert.equal(occupied.source, "已有备份");
    const saved = notes.get("项目/进度（切换前正文） (2).md")!;
    assert.ok(saved.source.startsWith("<!-- kotaracal-private-body-backup -->"));
    assert.ok(saved.source.endsWith(body));
    assert.equal(linkedId(saved.source), undefined);
    assert.equal((await store.description(file, task)).body, task.content);
    assert.doesNotMatch(file.source, /(?<!\r)\n/);
  }
});

test("弹窗打开后正文改变、任务更新或备份失败时不得替换原文", async () => {
  const { app, add, notes } = fakeApp();
  const store = new TaskNotes(app);
  const original = newNote(task) + "重要正文";
  const file = add("历史.md", original, task.id);
  const snapshot = await store.description(file, task);
  file.source += "新内容";
  await assert.rejects(store.switchMode(file, task, "body", "task", snapshot), /重新核对/);
  assert.equal(file.source, original + "新内容");
  file.source = original;
  await assert.rejects(store.switchMode(file, { ...task, title: "云端改标题" }, "body", "task", snapshot), /重新核对/);
  assert.equal(notes.size, 1);
  app.vault.create = async () => { throw new Error("模拟磁盘空间不足"); };
  await assert.rejects(store.switchMode(file, task, "body", "task", snapshot), /空间不足/);
  assert.equal(notes.size, 1);
  assert.equal(file.source, original);
});

test("切换描述时禁止操作同路径替身文件，也不覆盖备份期间的编辑", async () => {
  for (const replace of [true, false]) {
    const { app, add, notes } = fakeApp();
    const store = new TaskNotes(app);
    const original = newNote(task) + "重要正文";
    const file = add("原笔记.md", original, task.id);
    const snapshot = await store.description(file, task);
    if (replace) {
      notes.delete(file.path);
      add(file.path, original, task.id);
    } else {
      const create = app.vault.create;
      app.vault.create = async (...args) => {
        const result = await create(...args);
        file.source += "新记录";
        return result;
      };
    }
    await assert.rejects(store.switchMode(file, task, "body", "task", snapshot), /替换|已变更/);
    assert.equal(notes.get(file.path)?.source, replace ? original : original + "新记录");
  }
});
