import test from "node:test";
import assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import { NATIVE_PROJECT, NativeTasks, normalizeNativePath } from "../src/native-tasks";

type File = TFile & { body: string };

function createVault() {
  const files = new Map<string, File>();
  const reads: string[] = [];
  const writes: string[] = [];
  const opens: { file: File; line: number }[] = [];
  const tabs: { view: { file: File }; setEphemeralState: (state: { line: number }) => void }[] = [];
  const add = (path: string, body: string) => {
    const file = { path, body, extension: path.split(".").at(-1)! } as File;
    files.set(path, file);
    return file;
  };
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()].filter(f => f.extension === "md"),
      getFileByPath: (path: string) => files.get(path),
      cachedRead: async (f: File) => { reads.push(f.path); return f.body; },
      read: async (f: File) => f.body,
      process: async (f: File, change: (value: string) => string) => {
        f.body = change(f.body);
        writes.push(f.path);
        return f.body;
      },
    },
    workspace: {
      getLeavesOfType: () => tabs,
      revealLeaf() {},
      setActiveLeaf() {},
      getLeaf: () => ({
        openFile: async (file: File, options: { eState: { line: number } }) => {
          const setEphemeralState = ({ line }: { line: number }) => { opens.push({ file, line }); };
          setEphemeralState(options.eState);
          tabs.push({ view: { file }, setEphemeralState });
        },
      }),
    },
  } as unknown as App;
  const native = new NativeTasks(app);
  const scan = (path = "日记") => native.scan(true, path, "日记/滴答任务");
  return { native, files, add, scan, reads, writes, opens, tabs, app };
}

test("正文切换备份即使改名也不进入原生任务同步范围", async () => {
  const { native, add, scan } = createVault();
  for (const name of ["日记/备忘（切换前正文）.md", "日记/备忘（切换前正文） (2).md", "日记/Plan (original body).md"]) {
    add(name, "- [ ] private");
  }
  add("日记/改名.md", "<!-- dida-private-body-backup -->\r\n- [ ] private");
  add("日记/正文存档.md", "<!-- kotaracal-private-body-backup -->\n- [ ] private");
  add("日记/今天.md", "- [ ] normal");
  await scan();
  assert.deepEqual(native.tasks.map(task => task.title), ["normal"]);
});

test("New, previous and historical note prefixes are not checkbox sources, including incomplete links", async () => {
  const { app, add, writes } = createVault();
  const native = new NativeTasks(app, { notePrefix: "项目-", notePrefixHistory: ["old_"] });
  for (const prefix of ["k-", "kotaracal-", "kotarcal-", "dida-", "项目-", "old_"]) {
    add("日记/" + prefix + ".md", "---\n" + prefix + "description-mode: body\n---\n- [ ] private");
  }
  const normal = add("日记/normal.md", "- [ ] normal");
  await native.scan(true, "日记", "");
  assert.deepEqual(native.tasks.map(t => t.title), ["normal"]);
  normal.body = "---\nold_id: new-id\n---\n" + normal.body;
  await assert.rejects(native.stampMissing());
  assert.deepEqual(writes, []);
});

test("原生任务只读取启用的库内位置，排除同名前缀、任务笔记目录和已绑定文件", async () => {
  const { native, add, scan, reads, writes } = createVault();
  const text = "- [ ] 不应读取";
  add("日记/明天.md", "- [ ] 明天");
  add("日记/子文件夹/今天.md", "- [ ] 今天");
  add("日记草稿/今天.md", text);
  add("日记/滴答任务/已建.md", text);
  add("日记/已绑定.md", '\uFEFF---\r\n"dida-id": "abc"\r\n---\r\n' + text);
  add("日记/无效属性.md", "---\ndida-id: [abc\n---\n" + text);
  add("日记/已绑定空字段.md", "---\ndida-id:\n---\n" + text);
  add("日记/任务笔记.md", "---\nkotaracal-id: sample\n---\n" + text);
  add("日记/标识缺失.md", "---\nkotaracal-content: confidential\n---\n" + text);
  add("日记/双重标记.md", "---\nkotaracal-id: sample\ndida-id: another\n---\n" + text);
  await native.scan(false, "", "");
  assert.deepEqual(reads, []);
  await scan("日记/");
  assert.deepEqual(native.tasks.map(t => t.title), ["明天", "今天"]);
  assert.equal(reads.length, 8);
  assert.ok(native.tasks.every(t => t.id.startsWith("native-") && t.projectId === NATIVE_PROJECT.id));
  await scan("日记\\子文件夹\\今天.md");
  assert.deepEqual(native.tasks.map(t => t.title), ["今天"]);
  assert.deepEqual(writes, []);
  await native.scan(false, "", "");
  assert.deepEqual(native.tasks, []);
  for (const scope of ["日记/滴答任务", "日记/滴答任务/子目录", "日记/滴答任务/已建.md"]) {
    await assert.rejects(scan(scope), /本身.*文件或子目录.*父目录.*为防止重复任务，复选框扫描会跳过\[任务笔记目录\]/);
  }
  for (const path of ["", "/", "/root", "F:\\日记", "日记/../其他", "https://example.test", ".obsidian", "日\u007f记"]) {
    assert.throws(() => normalizeNativePath(path));
  }
});

test("只解析 Markdown 清单项，跳过属性、代码、注释和自定义状态", async () => {
  const { add, scan, native } = createVault();
  const file = add("日记/记录.md", [
    "---", "备注: |", "  - [ ] 示例", "---",
    "    - [ ] 缩进代码",
    "```md", "- [ ] 代码", "> - [ ] 引用示例", "```",
    "~~~", "- [ ] 围栏", "~~~",
    "<!--", "- [ ] HTML 注释", "-->", "%%", "- [ ] 笔记注释", "%%",
    "- [/] 进行中", "- [-] 已取消", "- [x] ", "文字 - [ ] 不是任务",
    "- [ ] 正文 `📅 2030-05-05`", "> - [X] 引用 📅 2028-02-29",
    "> ```md", "> - [ ] 引用围栏", "> ```", "2. [x] 末行",
  ].join("\r\n"));
  await scan();
  assert.deepEqual(native.tasks.map(t => [t.title, t.status, t.startDate]), [
    ["正文 `📅 2030-05-05`", 0, ""], ["引用", 2, "2028-02-29"], ["末行", 2, ""],
  ]);
  assert.equal(native.source(native.tasks[2].id)?.line, file.body.split("\r\n").indexOf("2. [x] 末行"));
});

test("按缩进关联父子，同名任务保持不同 ID，打开时定位到原行且复用标签页", async () => {
  const { native, add, scan, opens, tabs } = createVault();
  const file = add("日记/计划.md", [
    "1. [ ] 项目", "    * [ ] 待办", "        + [x] 细节", "    - [ ] 待办", "- [ ] 另一项",
  ].join("\r\n"));
  await scan();
  const [root, one, nested, two, last] = native.tasks;
  assert.equal(one.parentId, root.id);
  assert.equal(two.parentId, root.id);
  assert.equal(nested.parentId, one.id);
  assert.equal(last.parentId, undefined);
  assert.notEqual(one.id, two.id);
  await native.open(two.id);
  await native.open(one.id);
  assert.equal(tabs.length, 1);
  assert.deepEqual(opens, [{ file, line: 3 }, { file, line: 1 }]);
  await native.update(two, { status: 2 });
  assert.equal(file.body.split("\r\n")[3], "    - [x] 待办");
  assert.equal(native.get(one.id)?.status, 0);
  await native.update(native.get(two.id)!, { status: 0 });
  assert.equal(file.body.split("\r\n")[3], "    - [ ] 待办");
});

test("标题、日期和勾选只改目标字段，保留缩进、换行、标签、注释、任务标识及块引用", async () => {
  const { native, add, scan } = createVault();
  const before = "前言\r\n- [ ] 主任务\r\n\t*  [X]   ";
  const extra = " #工作/会议 🔼";
  const after = " ✅ 2026-12-11 <!-- 注释 --> <!-- dida-task:key_a --> ^定位-1  \r\n尾注\r\n";
  const file = add("日记/计划.md", before + "开会" + extra + " 📅 2026-12-13" + after);
  await scan();
  const initial = native.tasks[1];
  assert.equal(initial.title, "开会");
  assert.equal(native.source(initial.id)?.key, "key_a");
  await native.update(initial, { title: "准备会议", startDate: "2026-12-14" });
  assert.equal(file.body, before + "准备会议" + extra + " 📅 2026-12-14" + after);
  await native.update(native.get(initial.id)!, { status: 0, startDate: "" });
  assert.equal(file.body, before.replace("[X]", "[ ]") + "准备会议" + extra + after);
  assert.equal(native.source(initial.id)?.key, "key_a");
});

test("无日期、前置日期、日期变更与取消，插入标记保持末尾块 ID", async () => {
  const { native, add, scan } = createVault();
  const file = add("日记/日期.md", "- [ ] 无日期 #阅读 ^page-1  \n- [ ] 📅 2026-12-13 安排 #工作");
  await scan();
  const [first, second] = native.tasks;
  assert.equal(second.title, "安排");
  await native.setKey(first, "local-a");
  await native.update(first, { startDate: "2026-12-15" });
  assert.equal(file.body.split("\n")[0], "- [ ] 无日期 #阅读 📅 2026-12-15 <!-- kotaracal-task:local-a --> ^page-1  ");
  await native.update(second, { title: "新安排", startDate: "" });
  assert.equal(file.body.split("\n")[1], "- [ ] 新安排 #工作");
  await native.setKey(native.get(first.id)!, "");
  assert.equal(file.body.split("\n")[0], "- [ ] 无日期 #阅读 📅 2026-12-15 ^page-1  ");
});

test("原生任务逐文件批量分配标识，重扫不重复写入，复制的标识不合并", async () => {
  const { native, add, scan, writes } = createVault();
  const file = add("日记/项目.md", "- [ ] 项目 ^task-one\n  - [x] 子任务");
  add("日记/复制.md", "- [ ] 同名 <!-- dida-task:a -->\n- [ ] 同名 <!-- kotaracal-task:a -->");
  await scan();
  const [a, b, c, d] = native.tasks;
  assert.equal(writes.length, 0);
  assert.notEqual(c.id, d.id);
  assert.equal(native.source(c.id)?.key, native.source(d.id)?.key);
  await native.stampMissing();
  const key = native.source(a.id)!.key;
  assert.ok(key);
  assert.notEqual(key, native.source(b.id)!.key);
  assert.equal(native.get(b.id)!.parentId, a.id);
  assert.ok(file.body.includes("<!-- kotaracal-task:" + key + " --> ^task-one"));
  await scan();
  await native.stampMissing();
  assert.deepEqual(writes, ["日记/项目.md"]);
  assert.equal(native.source(a.id)?.key, key);
  await assert.rejects(native.setKey(native.get(a.id)!, "other"), /标识/);
});

test("其他插件追加完成时间后标识仍有效，不会当成新任务", async () => {
  const { native, add, scan, writes } = createVault();
  const file = add("日记/任务.md", "- [x] 买菜 <!-- dida-task:abc-123 --> ✅ 2026-12-14 ^ref");
  await scan();
  const [task] = native.tasks;
  assert.equal(task.title, "买菜");
  assert.equal(native.source(task.id)?.key, "abc-123");
  await native.stampMissing();
  assert.deepEqual(writes, []);
  await native.update(task, { title: "整理食材" });
  assert.equal(file.body, "- [x] 整理食材 <!-- dida-task:abc-123 --> ✅ 2026-12-14 ^ref");
});

test("编辑器存在尚未保存的修改时禁止覆盖原文", async () => {
  const { native, add, scan, tabs, writes } = createVault();
  const file = add("日记/任务.md", "- [ ] 原文");
  await scan();
  const [task] = native.tasks;
  await native.open(task.id);
  Object.assign(tabs[0].view, {
    getMode: () => "source", editor: { getValue: () => "- [ ] 尚未保存的内容" },
  });
  await assert.rejects(native.update(task, { status: 2 }), /变化/);
  assert.equal(file.body, "- [ ] 原文");
  assert.deepEqual(writes, []);
});

test("标记之前有改动的文件不写入，其他文件仍能标记", async () => {
  const { native, add, scan, writes } = createVault();
  const changed = add("日记/已改.md", "- [ ] 任务一\n- [ ] 任务二");
  const good = add("日记/有效.md", "- [ ] 可标记");
  await scan();
  changed.body += "刚刚修改";
  await assert.rejects(native.stampMissing(), /已改/);
  assert.equal(changed.body, "- [ ] 任务一\n- [ ] 任务二刚刚修改");
  assert.ok(good.body.includes("kotaracal-task:"));
  assert.deepEqual(writes, ["日记/有效.md"]);
});

test("拒绝过期界面、并发改动、同路径替换、重新绑定或不安全的远端字段", async () => {
  const { native, add, scan, writes, files } = createVault();
  const body = "- [ ] 例行任务 📅 2026-12-12";
  const file = add("日记/同步.md", body);
  await scan();
  const [old] = native.tasks;
  for (const patch of [{ status: -1 }, { title: " " }, { title: "注入\n- [ ] 第二行" }, { title: "注入 <!-- dida-task:bad -->" },
    { title: "标题 #标签" }, { startDate: "2026-12-13T13:00" }, { startDate: "2026-02-29" }]) {
    await assert.rejects(native.update(old, patch));
  }
  for (const edit of [body + " 尾注", "移位\n" + body, body + "\n" + body, "---\ndida-id: 1\n---\n" + body]) {
    file.body = edit;
    await assert.rejects(native.update(old, { status: 2 }), /变化/);
    assert.equal(file.body, edit);
  }
  file.body = body;
  const other = add(file.path, body);
  await assert.rejects(native.update(old, { status: 2 }), /变化/);
  assert.equal(other.body, body);
  files.set(file.path, file);
  await native.refresh(file);
  assert.deepEqual(writes, []);
  await native.update(old, { title: "新标题" });
  await assert.rejects(native.update(old, { status: 2 }), /变化/);
});

test("增量刷新仅访问变动文件，移出目录、删除、移入及外部编辑均能正确更新", async () => {
  const { native, add, scan, reads, files } = createVault();
  const file = add("日记/原路径.md", "- [ ] 任务");
  add("日记/其他.md", "- [ ] 不变");
  await scan();
  reads.length = 0;
  const [task] = native.tasks;
  file.body = "- [x] 修改 📅 2028-01-03";
  await native.refresh(file);
  assert.equal(native.tasks[0].status, 2);
  assert.equal(native.tasks[0].startDate, "2028-01-03");
  const rename = async (name: string) => {
    const old = file.path;
    files.delete(old);
    file.path = name;
    files.set(name, file);
    await native.refresh(file, old);
  };
  await rename("其他/外部.md");
  assert.equal(native.get(task.id), undefined);
  assert.equal(native.tasks.length, 1);
  await rename("日记/重命名.md");
  assert.equal(native.tasks.length, 2);
  files.delete(file.path);
  await native.refresh(file, file.path);
  assert.deepEqual(native.tasks.map(t => t.title), ["不变"]);
  assert.deepEqual(reads, ["日记/原路径.md", "日记/重命名.md"]);
});
