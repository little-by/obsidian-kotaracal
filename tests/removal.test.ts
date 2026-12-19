import { test } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import type { Task } from "../src/model";
import { linkedId, newNote } from "../src/notes-format";
import { prepareRemoval } from "../src/removal";
import { findLeftovers, handleLeftover, handleLeftovers } from "../src/leftovers";

const task: Task = {
  id: "one", projectId: "work", title: "周计划", content: "保留原始描述", priority: 1,
  tags: ["本周"], startDate: "2026-12-14", dueDate: "", isAllDay: true,
  timeZone: "Asia/Hong_Kong", status: 0, repeatFlag: "",
};
const original = newNote(task) + "# 私人记录\n不会上传的正文\n";
type File = { path: string; basename: string; extension: string; source: string; cachedId?: string };

function fixture(path = "工作/周计划.md") {
  const files = new Map<string, File>();
  const folders = new Set<string>();
  const trash: { file: File; system: boolean }[] = [];
  const moves: string[] = [];
  const hooks = { onFolder: () => {}, onRead: () => {} };
  function add(path: string, source: string) {
    assert.ok(!files.has(path), "禁止覆盖已有文件");
    const file = {
      path, basename: path.slice(path.lastIndexOf("/") + 1, -3), extension: "md",
      source, cachedId: linkedId(source),
    };
    files.set(path, file);
    return file;
  }
  function move(file: File, to: string) {
    assert.ok(!files.has(to), "禁止覆盖已有文件");
    files.delete(file.path);
    file.path = to;
    file.basename = to.slice(to.lastIndexOf("/") + 1, -3);
    files.set(to, file);
  }
  const app = {
    metadataCache: {
      getFileCache: (f: File) => ({ frontmatter: { "kotaracal-id": f.cachedId } }),
    },
    vault: {
      getMarkdownFiles: () => [...files.values()],
      getFileByPath: (name: string) => files.get(name),
      getAbstractFileByPath: (name: string) => files.get(name) ?? folders.has(name),
      getFolderByPath: (name: string) => folders.has(name),
      createFolder: async (name: string) => {
        assert.ok(!folders.has(name));
        folders.add(name);
        hooks.onFolder();
      },
      cachedRead: async (f: File) => f.source,
      read: async (f: File) => {
        hooks.onRead();
        return f.source;
      },
      trash: async (file: File, system: boolean) => {
        trash.push({ file, system });
        files.delete(file.path);
      },
    },
    fileManager: {
      renameFile: async (file: File, target: string) => {
        moves.push(target);
        move(file, target);
      },
    },
  } as unknown as App;
  const file = add(path, original);
  return { app, file, files, moves, folders, trash, hooks, add, move, entry: { task, path } };
}

test("遗留笔记检查仅列出未归档、未关联文件，任务恢复后禁止误处理", async () => {
  const f = fixture();
  f.add("其他.md", "未关联正文");
  f.add("其他/已归档/去年.md", newNote({ ...task, id: "old" }));
  f.add("已同步.md", newNote({ ...task, id: "bound" }));
  const entries = [{ task: { ...task, id: "bound" } }];
  const items = await findLeftovers(f.app, entries);
  assert.deepEqual(items.map(item => item.id), ["one"]);
  await assert.rejects(handleLeftover(f.app, [...entries, f.entry], items[0], "trash"), /变化/);
  assert.equal(f.trash.length, 0);
  await handleLeftover(f.app, entries, items[0], "archive");
  assert.equal(f.moves.length, 1);
  assert.deepEqual(await findLeftovers(f.app, entries), []);
});

test("扫描可报告重复 ID 和格式错误，继续列出其他遗留笔记", async () => {
  const f = fixture();
  f.add("副本.md", original);
  const bad = f.add("异常.md", newNote({ ...task, id: "bad" }));
  bad.source = "---\nk-id: bad\nk-title: [\n---\n";
  f.add("单独.md", newNote({ ...task, id: "valid" }));
  await assert.rejects(findLeftovers(f.app, []), /重复/);
  const problems = new Map<string, string>();
  const items = await findLeftovers(f.app, [], undefined, (path, error) => problems.set(path, error));
  assert.deepEqual(items.map(item => item.path), ["单独.md"]);
  assert.match(problems.get(f.entry.path)!, /重复/);
  assert.match(problems.get("副本.md")!, /重复/);
  assert.ok(problems.get("异常.md"));
});

test("本次跳过不备份、不改动文件，重新检查仍会列出这些笔记", async () => {
  const f = fixture();
  f.add("其他.md", newNote({ ...task, id: "other" }));
  const items = await findLeftovers(f.app, []);
  const results = await handleLeftovers(f.app, [], items, "keep", undefined, async () => assert.fail());
  assert.deepEqual(results, items.map(item => ({ item, ok: true })));
  assert.deepEqual(await findLeftovers(f.app, []), items);
  assert.equal(f.moves.length + f.trash.length + f.folders.size, 0);
});

test("批量归档只备份有效选项一次，跳过已恢复、改名、改写和未勾选的文件", async () => {
  const f = fixture();
  const moved = f.add("待移动.md", newNote({ ...task, id: "moved" }));
  f.add("待归档.md", newNote({ ...task, id: "valid" }));
  f.add("已恢复.md", newNote({ ...task, id: "restored" }));
  const stat = { mtime: 1 };
  Object.assign(f.add("有更新.md", newNote({ ...task, id: "changed" })), { stat });
  f.add("未勾选.md", newNote({ ...task, id: "unselected" }));
  const selected = (await findLeftovers(f.app, [])).slice(0, -1);
  f.move(moved, "改名.md");
  stat.mtime++;
  const entries = [{ task: { ...task, id: "online" }, written: { ...task, id: "restored" } }];
  const backups: string[][] = [];
  let scans = 0;
  const files = f.app.vault.getMarkdownFiles;
  f.app.vault.getMarkdownFiles = () => { scans++; return files(); };
  const results = await handleLeftovers(f.app, entries, selected, "archive", undefined, async paths => {
    backups.push(paths);
    assert.deepEqual(f.moves, []);
  });
  assert.deepEqual(backups, [[f.entry.path, "待归档.md"]]);
  assert.deepEqual(results.map(r => r.item), selected);
  assert.deepEqual(results.map(r => r.ok), [true, false, true, false, false]);
  assert.deepEqual(f.moves, ["工作/已归档/周计划.md", "已归档/待归档.md"]);
  assert.ok(scans <= 2, "每轮检查共用笔记索引");
});

test("备份失败时所有有效选项保持原样，单独保留无效选项的失败原因", async () => {
  const f = fixture();
  f.add("已关联.md", newNote({ ...task, id: "other" }));
  f.add("其他.md", newNote({ ...task, id: "valid" }));
  const items = await findLeftovers(f.app, []);
  const results = await handleLeftovers(f.app, [{ task: { ...task, id: "other" } }], items, "trash", undefined,
    async () => { throw new Error("备份失败"); });
  const errors = results.map(r => r.ok ? "" : r.error);
  assert.equal(errors[0], "备份失败");
  assert.match(errors[1], /变化/);
  assert.equal(errors[2], "备份失败");
  assert.deepEqual(f.trash, []);
  assert.equal(f.files.size, 3);
});

test("批量准备期间原路径出现无关文件，不将替换文件加入备份或回收站", async () => {
  const f = fixture();
  const valid = f.add("其他.md", newNote({ ...task, id: "valid" }));
  const items = await findLeftovers(f.app, []);
  let reads = 0;
  f.hooks.onRead = () => {
    if (++reads !== 2) return;
    f.move(f.file, "新位置.md");
    f.add(f.entry.path, "另一篇笔记");
  };
  const backups: string[][] = [];
  const results = await handleLeftovers(f.app, [], items, "trash", undefined, async paths => { backups.push(paths); });
  assert.deepEqual(backups, [["其他.md"]]);
  assert.deepEqual(results.map(r => r.ok), [false, true]);
  assert.deepEqual(f.trash, [{ file: valid, system: false }]);
  assert.equal(f.files.get(f.entry.path)?.source, "另一篇笔记");
});

test("批量回收前重新核对备份期间的正文、ID 冲突和恢复的任务，其他文件继续处理", async () => {
  const f = fixture();
  const copy = f.add("重复.md", newNote({ ...task, id: "copy" }));
  f.add("已恢复.md", newNote({ ...task, id: "restored" }));
  const valid = f.add("其他.md", newNote({ ...task, id: "valid" }));
  const items = await findLeftovers(f.app, []);
  const entries: { task: Task }[] = [];
  const results = await handleLeftovers(f.app, entries, items, "trash", undefined, async () => {
    f.file.source += "刚刚修改";
    f.add("副本.md", copy.source);
    entries.push({ task: { ...task, id: "restored" } });
  });
  assert.deepEqual(results.map(r => r.ok), [false, false, false, true]);
  assert.deepEqual(f.trash, [{ file: valid, system: false }]);
  assert.equal(f.file.source, original + "刚刚修改");
});

test("保留策略不移动、删除、改写或新建文件", async () => {
  const f = fixture();
  const keep = await prepareRemoval(f.app, f.entry, "keep");
  await keep();
  assert.deepEqual([...f.files.keys()], [f.entry.path]);
  assert.equal(f.file.source, original);
  assert.equal(f.moves.length + f.trash.length + f.folders.size, 0);
});

test("回收策略只调用 vault.trash(file, false)，准备阶段不改变文件", async () => {
  const f = fixture();
  const remove = await prepareRemoval(f.app, f.entry, "trash");
  assert.equal(f.files.get(f.entry.path), f.file);
  assert.deepEqual(f.trash, []);
  await remove();
  assert.deepEqual(f.trash, [{ file: f.file, system: false }]);
  assert.equal(f.file.source, original);
  assert.equal(f.moves.length + f.folders.size, 0);
});

test("Reviewing and archiving orphans recognizes earlier custom prefixes", async () => {
  const f = fixture();
  const prefs = { notePrefix: "today-", notePrefixHistory: ["previous_"] };
  f.file.source = newNote(task, "body", { notePrefix: "previous_" });
  f.app.metadataCache.getFileCache = () => ({ frontmatter: { previous_id: task.id } });
  const [leftover] = await findLeftovers(f.app, [], prefs);
  assert.equal(leftover.id, task.id);
  await handleLeftover(f.app, [], leftover, "archive", prefs);
  assert.deepEqual(f.moves, ["工作/已归档/周计划.md"]);
  assert.ok(f.file.source.includes("previous_id:"));
});

test("归档时通过文件管理器移动至同级已归档目录，连续重名时保留旧文件", async () => {
  const f = fixture();
  f.folders.add("工作/已归档");
  const old = f.add("工作/已归档/周计划.md", "历史正文");
  const second = f.add("工作/已归档/周计划 (2).md", "历史正文二");
  const archive = await prepareRemoval(f.app, f.entry, "archive");
  assert.equal(f.file.path, f.entry.path);
  await archive();
  assert.deepEqual(f.moves, ["工作/已归档/周计划 (3).md"]);
  assert.equal(f.file.source, original);
  assert.equal(old.source, "历史正文");
  assert.equal(second.source, "历史正文二");
  assert.equal(f.trash.length, 0);
});

test("根目录、同名后缀文件夹和已有归档目录能正确区分", async () => {
  for (const [source, target] of [
    ["周计划.md", "已归档/周计划.md"],
    ["工作/之前已归档/周计划.md", "工作/之前已归档/已归档/周计划.md"],
    ["已归档/周计划.md", ""],
    ["任务/已归档/周计划.md", ""],
  ]) {
    const f = fixture(source);
    const archive = await prepareRemoval(f.app, f.entry, "archive");
    await archive();
    assert.deepEqual(f.moves, target ? [target] : [], source);
    assert.equal(f.folders.size, target ? 1 : 0);
  }
});

for (const action of ["archive", "trash"] as const) {
  test(action + " 保护未保存的笔记，覆盖待删除、清理遗留和远端请求等待期间的编辑", async () => {
    const f = fixture();
    let text = original + "尚未保存";
    const view = { file: f.file, getMode: () => "source", editor: { getValue: () => text } };
    Object.assign(f.app, { workspace: { getLeavesOfType: () => [{ view }] } });
    await assert.rejects(prepareRemoval(f.app, f.entry, action), /保存笔记再重试/);
    const [leftover] = await findLeftovers(f.app, []);
    await assert.rejects(handleLeftover(f.app, [], leftover, action), /保存笔记再重试/);
    text = original;
    const apply = await prepareRemoval(f.app, f.entry, action);
    text += "刚刚修改";
    await assert.rejects(apply(), /保存笔记再重试/);
    if (action === "archive") {
      text = original;
      f.hooks.onFolder = () => { text += "归档期间继续写入"; };
      await assert.rejects(apply(), /保存笔记再重试/);
    }
    assert.equal(f.trash.length + f.moves.length, 0);
    assert.equal(f.files.get(f.entry.path), f.file);
  });

  test(action + " 以实际关联 ID 定位已重命名笔记，不影响旧路径的新文件", async () => {
    const f = fixture();
    f.move(f.file, "其他/改名.md");
    const unrelated = f.add(f.entry.path, "无关文件");
    const apply = await prepareRemoval(f.app, f.entry, action);
    await apply();
    assert.equal(f.files.get(f.entry.path), unrelated);
    assert.equal(unrelated.source, "无关文件");
    if (action === "archive") assert.equal(f.file.path, "其他/已归档/改名.md");
    else assert.equal(f.trash[0].file, f.file);
  });

  test(action + " 缺少笔记时不建文件，ID 不符或重复关联时停止处理", async () => {
    const f = fixture();
    f.files.clear();
    const apply = await prepareRemoval(f.app, f.entry, action);
    await apply();
    assert.equal(f.files.size, 0);
    const other = f.add(f.entry.path, newNote({ ...task, id: "other" }));
    await assert.rejects(prepareRemoval(f.app, f.entry, action), /关联|ID/);
    f.files.delete(other.path);
    f.add(f.entry.path, original);
    f.add("副本.md", original);
    await assert.rejects(prepareRemoval(f.app, f.entry, action), /重复/);
    assert.equal(f.trash.length + f.moves.length + f.folders.size, 0);
  });

  test(action + " 请求过程中修改正文、移动笔记或替换同路径文件时保留原文件", async () => {
    for (const change of ["body", "move", "replace", "duringRead"]) {
      const f = fixture();
      const apply = await prepareRemoval(f.app, f.entry, action);
      if (change === "body") f.file.source += "新编辑";
      if (change === "move") f.move(f.file, "改动.md");
      if (change === "replace") {
        f.files.delete(f.entry.path);
        f.add(f.entry.path, original);
      }
      if (change === "duringRead") f.hooks.onRead = () => f.move(f.file, "刚改名.md");
      await assert.rejects(apply(), /修改|移动|变化|变更/, change);
      assert.equal(f.trash.length + f.moves.length, 0);
      assert.equal(f.files.size, 1);
    }
  });
}

test("新建归档文件夹期间笔记被改动，拒绝移动刚编辑的文件", async () => {
  const f = fixture();
  const archive = await prepareRemoval(f.app, f.entry, "archive");
  f.hooks.onFolder = () => { f.file.source += "尚未同步的正文"; };
  await assert.rejects(archive(), /修改|移动|变化|变更/);
  assert.equal(f.moves.length, 0);
  assert.equal(f.file.path, f.entry.path);
  assert.equal(f.file.source, original + "尚未同步的正文");
});
