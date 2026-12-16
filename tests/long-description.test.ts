import { test } from "node:test";
import assert from "node:assert/strict";
import type { TFile } from "obsidian";
import { DidaApi, type Transport } from "../src/api";
import { reconcileFiles } from "../src/bridge";
import { draft } from "../src/merge";
import type { Task } from "../src/model";
import { linkedId, newNote, readNote, updateNote } from "../src/notes-format";
import { emptyState, pending, resolve, SyncEngine, type Entry } from "../src/sync";

const body = [
  "# 长篇笔记 🧑‍💻", "", "[[项目计划]] 与 **正文**", "---", "春夏秋冬月".repeat(10_000),
  "", "```js", "const tail = '🌙';", "```", "", "最后一行  ", "",
].join("\n");
const prefix = body.slice(0, 4096);

// Only mock the network and the file. Keep the real API payload, readback,
// three-way merges, ID change and Markdown rewrite in each sync cycle.
function fixture(mode: "新建" | "更新") {
  const initial = { ...draft("inbox", ""), title: "长篇笔记", id: "server1", content: "旧描述" };
  const task = mode === "新建" ? { ...initial, id: "local-draft", content: "" } : initial;
  const file = { path: "长篇笔记.md" } as TFile;
  const entry: Entry = { task, written: task, path: file.path, base: mode === "新建" ? undefined : initial };
  const state = emptyState();
  state.entries.push(entry);
  let source = newNote({ ...task, content: body }, "body");
  const files = {
    async locate(id: string) { return linkedId(source) === id ? file : null; },
    async read(_file: TFile, current: Task) { return readNote(source, current); },
    async write(_file: TFile, previous: Task, next: Task) { source = updateNote(source, previous, next); },
  };
  const server = {
    task: entry.base,
    writes: [] as Partial<Task>[],
    reply: "正常" as "正常" | "拒绝" | "仅响应截短" | "实际截短",
    summary: false,
  };
  const response = (value: unknown, status = 200) => ({ status, text: JSON.stringify(value) });
  const transport: Transport = async request => {
    const path = new URL(request.url).pathname.replace("/open/v1", "");
    if (path === "/project" || path === "/task/completed") return response([]);
    if (path === "/project/inbox/data") {
      const listed = server.summary && server.task ? { ...server.task, content: prefix } : server.task;
      return response({ tasks: listed ? [listed] : [] });
    }
    if (path === "/project/inbox/task/server1") return server.task ? response(server.task) : response({}, 404);
    if (request.method === "POST" && path === (server.task ? "/task/server1" : "/task")) {
      const edit = JSON.parse(request.body!) as Partial<Task>;
      server.writes.push(edit);
      if (server.reply === "拒绝") return response({}, 413);
      server.task = { ...(server.task ?? initial), ...edit };
      if (server.reply === "实际截短") server.task.content = prefix;
      return response(server.reply === "仅响应截短" ? { ...server.task, content: prefix } : server.task);
    }
    throw new Error("未预期的请求 " + path);
  };
  async function sync(expected = body) {
    await reconcileFiles(state.entries, files);
    await new SyncEngine(state, new DidaApi("test", transport), async () => {}).sync();
    await reconcileFiles(state.entries, files);
    assert.equal(state.entries.length, 1);
    assert.equal(entry.noteError, undefined);
    assert.equal(linkedId(source), entry.task.id);
    const actual = readNote(source, entry.task).content;
    assert.equal(actual.length, expected.length, "文件正文长度异常");
    assert.ok(actual === expected && entry.task.content === expected, "文件和日历均应保留逐字一致的正文");
  }
  function editBody(content: string) {
    source = updateNote(source, entry.task, { ...entry.task, content });
  }
  return { entry, server, sync, editBody };
}

for (const mode of ["新建", "更新"] as const) {
  test(`${mode}时五万字中文、表情、Markdown 及尾部空白完整往返，POST 摘要由单任务回读核实`, async () => {
    const { entry, server, sync } = fixture(mode);
    server.reply = "仅响应截短";
    await sync();
    await sync();
    assert.equal(server.writes.length, 1);
    assert.ok(server.writes[0].content === body && server.task?.content === body);
    assert.equal(entry.problem, undefined);
    assert.equal(pending(entry), false);
    assert.equal(entry.task.id, "server1");
  });

  test(`${mode}长正文遇到 HTTP 413 后保留文件，停止重复提交，缩短正文后恢复同步`, async () => {
    const { entry, server, sync, editBody } = fixture(mode);
    server.reply = "拒绝";
    await sync();
    assert.ok(server.writes[0]?.content === body);
    assert.match(entry.problem?.message ?? "", /413/);
    await sync();
    assert.ok(entry.problem && pending(entry));
    assert.equal(server.writes.length, 1);
    server.reply = "正常";
    editBody("精简的正文");
    await sync("精简的正文");
    assert.equal(server.writes.length, 2);
    assert.ok(server.task?.content === "精简的正文");
    assert.equal(entry.problem, undefined);
    assert.equal(pending(entry), false);
  });

  test(`${mode}时服务端实际截短正文，连续两次同步均保留原文和云端 ID，暂停重复上传`, async () => {
    const { entry, server, sync } = fixture(mode);
    server.reply = "实际截短";
    await sync();
    assert.ok(entry.problem);
    await sync();
    assert.ok(entry.problem && pending(entry));
    assert.equal(entry.task.id, "server1");
    assert.equal(server.writes.length, 1);
  });
}

test("已成功同步的长正文遇到列表摘要，单任务详情仍完整时不缩短本地正文", async () => {
  const { entry, server, sync } = fixture("更新");
  await sync();
  server.summary = true;
  await sync();
  assert.equal(entry.problem, undefined);
  assert.equal(server.writes.length, 1);
});

for (const choice of ["mine", "theirs"] as const) {
  test(`已同步长正文在列表和详情中都只剩前缀，先保留文件，待用户选择${choice === "mine" ? "本地" : "云端"}版本`, async () => {
    const { entry, server, sync } = fixture("更新");
    await sync();
    server.task = { ...server.task!, content: prefix };
    await sync();
    await sync();
    assert.ok(entry.problem);
    assert.equal(server.writes.length, 1);
    resolve(entry, choice);
    const expected = choice === "mine" ? body : prefix;
    await sync(expected);
    assert.ok(server.task.content === expected);
    assert.equal(entry.problem, undefined);
    assert.equal(pending(entry), false);
  });
}

test("仅修改优先级时服务端截短了未提交的正文，不能用短版本覆盖文件", async () => {
  const { entry, server, sync } = fixture("更新");
  await sync();
  entry.task = { ...entry.task, priority: 5 };
  server.reply = "实际截短";
  await sync();
  await sync();
  assert.equal(server.writes.length, 2);
  assert.equal(server.writes[1].content, undefined);
  assert.ok(entry.problem);
});

test("长正文仍可从云端正常改写为短文或明确清空", async () => {
  const { entry, server, sync } = fixture("更新");
  await sync();
  for (const content of ["重新总结的摘要", body, ""]) {
    server.task = { ...server.task!, content };
    await sync(content);
    assert.equal(entry.problem, undefined);
  }
  assert.equal(server.writes.length, 1);
});
