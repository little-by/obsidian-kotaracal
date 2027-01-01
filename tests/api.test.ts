import test from "node:test";
import assert from "node:assert/strict";
import { DidaApi, DidaApiError, type Transport } from "../src/api";
import { fromDidaDate, toDidaDate } from "../src/api-dates";
import type { Task } from "../src/model";

const sample = {
  id: "first",
  projectId: "p1",
  title: "准备周报",
  content: "数据说明",
  tags: ["工作"],
  priority: 3,
  startDate: "2026-10-31T16:00:00.000+0000",
  dueDate: "2026-11-01T16:00:00+0000",
  isAllDay: true,
  timeZone: "Asia/Shanghai",
  reminders: ["TRIGGER:PT0S"],
  repeatFlag: "RRULE:FREQ=WEEKLY;INTERVAL=1",
  status: 0,
};

function mock(...responses: Array<{ status?: number; json?: unknown }>) {
  const calls: Array<Parameters<Transport>[0]> = [];
  const api = new DidaApi(" Bearer test-token ", async options => {
    calls.push(options);
    const response = responses.shift();
    if (!response) throw new Error("Unexpected call");
    return { status: response.status ?? 200, text: JSON.stringify(response.json) ?? "" };
  });
  return { api, calls };
}

test("恢复原生复选框使用最小批量更新并回读核对，拒绝或忽略字段都不算成功", async () => {
  for (const status of [0, 2, undefined]) {
    const { api, calls } = mock({ json: { id2error: {} } }, { json: { ...sample, status } });
    const task = await api.reopen("p1", "first");
    assert.equal(task?.status ?? null, status === 0 ? 0 : null);
    assert.match(calls[0].url, /task\/batch$/);
    assert.deepEqual(JSON.parse(calls[0].body!), { update: [{ id: "first", projectId: "p1", status: 0 }] });
    assert.match(calls[1].url, /project\/p1\/task\/first$/);
  }
  const { api, calls } = mock({ json: { id2error: { first: "REFUSED" } } });
  assert.equal(await api.reopen("p1", "first"), null);
  assert.equal(calls.length, 1);
});

test("转仅本地会拦截无法完整保留的云端资料，普通读取不受影响", async () => {
  const item = { id: "item", title: "一项", status: 0 };
  const basic = { ...sample, reminders: [], childIds: [], attachments: [], commentCount: 0, hasComments: false };
  for (const details of [
    { reminders: ["TRIGGER:PT0S"] }, { attachments: [{ id: "hidden" }] }, { attachmentIds: ["file"] },
    { attachmentCount: 1 }, { hasAttachments: true }, { commentCount: 1 }, { comments: ["hidden"] },
    { assignee: 123 }, { location: { name: "example" } }, { desc: "另一段描述" },
    { items: [{ ...item, startDate: sample.startDate }] }, { items: [{ ...item, dueDate: sample.dueDate }] },
    { items: [{ ...item, reminders: ["alarm"] }] },
  ]) {
    const { api, calls } = mock({ json: { ...basic, ...details } });
    const task = (await api.get("p1", "first"))!;
    assert.equal(task.title, sample.title);
    api.verifyChildren(task, new Set());
    assert.throws(() => api.verifyLocalCopy(task), /无法完整保留/);
    assert.deepEqual(calls.map(c => c.method), ["GET"]);
  }
  const { api } = mock({ json: { ...basic, items: [{ ...item, startDate: null }], desc: sample.content } });
  const safe = (await api.get("p1", "first"))!;
  api.verifyLocalCopy(safe);
  assert.throws(() => api.verifyLocalCopy({ ...safe, projectId: "other" }), /无法核对/);
});

test("从滴答删除前必须能核实全部子任务，缺少信息或仍有未保存子任务时保留云端原件", async () => {
  for (const details of [{}, { childIds: ["older"] }, { childIds: ["older", "older"] },
    { childCount: 1 }, { childIds: [], hasChildren: true }, { children: [{ id: "more" }] }]) {
    const { api } = mock({ json: { ...sample, ...details } });
    const task = (await api.get("p1", "first"))!;
    assert.throws(() => api.verifyChildren(task, new Set()), /子任务/);
  }
  for (const details of [{ childIds: [] }, { hasChildren: false }, { childCount: 0 }]) {
    const { api } = mock({ json: { ...sample, ...details } });
    api.verifyChildren((await api.get("p1", "first"))!, new Set());
  }
  const { api } = mock({ json: { ...sample, childIds: ["older"] } });
  api.verifyChildren((await api.get("p1", "first"))!, new Set(["older"]));
});

test("清单合并预检拒绝只读来源或目标，其他只读清单仍可正常显示", async () => {
  const response = { json: [{ id: "readOnly", permission: "read" }, { id: "shared", permission: "COMMENT" },
    { id: "mine", permission: "write" }] };
  const { api, calls } = mock(response, response, response);
  await assert.rejects(api.projects(["readOnly", "mine"]), /权限/);
  await assert.rejects(api.projects(["mine", "shared"]), /权限/);
  assert.equal((await api.projects(["mine"])).length, 4);
  assert.ok(calls.every(call => call.method === "GET"));
});

test("只读取任务清单，收集箱使用统一 ID，写入时恢复云端 ID", async () => {
  const { api, calls } = mock(
    { json: [
      { id: "inbox9090", name: "Inbox" },
      { id: "p1", name: "项目", color: "#abc" },
      { id: "p2", closed: true },
      { id: "p3", kind: "NOTE" },
    ] },
    { json: { tasks: [{ ...sample, projectId: "inbox9090" }, { kind: "NOTE" }] } },
    { status: 201 },
  );
  assert.deepEqual(await api.projects(), [{ id: "inbox", name: "收集箱" }, { id: "p1", name: "项目", color: "#abc" }]);
  const tasks = await api.tasks("inbox");
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].projectId, "inbox");
  assert.equal(tasks[0].startDate, "2026-11-01");
  assert.equal(tasks[0].dueDate, "2026-11-02");
  await api.complete(tasks[0].projectId, tasks[0].id);
  assert.deepEqual(calls.map(c => [c.method, c.url.replace("https://api.dida365.com/open/v1", "")]), [
    ["GET", "/project"], ["GET", "/project/inbox/data"], ["POST", "/project/inbox9090/task/first/complete"],
  ]);
  assert.ok(calls.every(c => c.headers.Authorization === "Bearer test-token" && c.throw === false));
});

test("创建任务清单指定 list 类型、名称和颜色，使用滴答分配的 ID", async () => {
  const saved = { id: "p2", name: "旅行", color: "#FF8800" };
  const { api, calls } = mock({ json: [] }, { json: { ...saved, kind: "TASK", sortOrder: 17 } });
  assert.deepEqual(await api.createProject(" 旅行 ", "#ff8800"), saved);
  assert.deepEqual(calls.map(c => c.method), ["GET", "POST"]);
  assert.equal(calls[1].url, "https://api.dida365.com/open/v1/project");
  assert.deepEqual(JSON.parse(calls[1].body!), { kind: "TASK", viewMode: "list", name: "旅行", color: "#ff8800" });
});

test("立即创建或编辑清单时核验收集箱，账号不同或无法确认时不发送清单名称", async () => {
  const before = { id: "p1", name: "项目" };
  for (const update of [true, false]) {
    for (const inboxId of ["inbox808", "inbox"]) {
      const calls: string[] = [];
      const api = new DidaApi("demo", async request => {
        const path = request.url.split("/open/v1")[1];
        calls.push(request.method + " " + path);
        const result = path === "/project" ? [before] : { project: { id: inboxId }, tasks: [] };
        return { status: 200, text: JSON.stringify(result) };
      }, "inbox725");
      await assert.rejects(update ? api.updateProject(before, "新名") : api.createProject("新名"), /账号不符/);
      assert.deepEqual(calls, ["GET /project", "GET /project/inbox/data"]);
    }
  }
});

test("清单列表已能核验账号或尚无专属收集箱标识时，不另行读取任务", async () => {
  for (const inboxId of ["inbox725", "inbox"]) {
    const calls: string[] = [];
    const api = new DidaApi("demo", async request => {
      calls.push(request.method + " " + request.url.split("/open/v1")[1]);
      const rows = inboxId === "inbox" ? [] : [{ id: inboxId, name: "Inbox" }];
      return { status: 200, text: JSON.stringify(request.method === "GET" ? rows : { id: "p1", name: "新名" }) };
    }, inboxId);
    assert.equal((await api.createProject("新名")).id, "p1");
    assert.deepEqual(calls, ["GET /project", "POST /project"]);
  }
});

test("清单创建收到 201 空响应，复查时按新 ID 区分被改名的旧清单和新清单", async () => {
  const saved = { id: "p2", name: "旅行", color: "#456789" };
  const { api, calls } = mock(
    { json: [{ id: "p1", name: "出行" }] }, { status: 201 },
    { json: [{ ...saved, id: "p1" }, { ...saved, id: "note", kind: "NOTE" }, saved] },
  );
  assert.deepEqual(await api.createProject("旅行", ""), saved);
  assert.deepEqual(calls.map(c => c.method), ["GET", "POST", "GET"]);
  assert.equal(JSON.parse(calls[1].body!).color, undefined);
});

test("清单重命名和改色分别处理并发，空颜色不重置滴答原色，更新只提交变化的字段", async () => {
  const before = { id: "p1", name: "周末", color: "#ABCDEF" };
  const differentColor = { ...before, color: "#334455", viewMode: "kanban", sortOrder: 12 };
  const renamed = { id: "p1", name: "休闲", color: "#334455" };
  const newTitle = { ...before, name: "假日" };
  const { api, calls } = mock(
    { json: [differentColor] }, { status: 201 }, { json: [renamed] },
    { json: [newTitle] }, { json: { ...newTitle, color: "#112233" } },
    { json: [differentColor] }, { json: [renamed] },
  );
  assert.deepEqual(await api.updateProject(before, "休闲", ""), renamed);
  assert.deepEqual(await api.updateProject(before, "周末", "#112233"), { ...newTitle, color: "#112233" });
  assert.equal((await api.updateProject(before, "周末", "#abcdef")).color, "#334455");
  assert.deepEqual(await api.updateProject(before, "休闲", "#334455"), renamed);
  const posts = calls.filter(c => c.method === "POST");
  assert.ok(posts.every(c => c.url.endsWith("/project/p1")));
  assert.deepEqual(posts.map(c => JSON.parse(c.body!)), [{ name: "休闲" }, { color: "#112233" }]);
});

test("清单写入前拦截空名、颜色格式、特殊 ID、重名、无权限和云端同字段冲突", async () => {
  const project = { id: "p1", name: "设计", color: "#102030" };
  const { api, calls } = mock(
    { json: [project] }, { json: [{ ...project, kind: "NOTE" }] }, { json: [{ ...project, closed: true }] },
    { json: [{ ...project, permission: "read" }] }, { json: [{ ...project, name: "云端" }] },
    { json: [{ ...project, color: "#223344" }] }, { json: [project, { id: "p2", name: "旅行" }] },
  );
  await assert.rejects(api.createProject("  "), /名称/);
  await assert.rejects(api.createProject("出游", "#333"), /颜色/);
  for (const id of ["inbox", "inbox123", "../p1"]) {
    await assert.rejects(api.updateProject({ ...project, id }, "新名称"), /收集箱|ID 无效/);
  }
  assert.equal(calls.length, 0);
  await assert.rejects(api.createProject(" 设计 "), /同名/);
  await assert.rejects(api.updateProject(project, "新名称"), /不可用/);
  await assert.rejects(api.updateProject(project, "新名称"), /不可用/);
  await assert.rejects(api.updateProject(project, "新名称"), /权限/);
  await assert.rejects(api.updateProject(project, "新名称"), /已更改/);
  await assert.rejects(api.updateProject(project, "设计", "#112233"), /已更改/);
  await assert.rejects(api.updateProject(project, "旅行"), /同名/);
  assert.ok(calls.every(c => c.method === "GET"));
});

test("清单响应不完整、复查失败或结果不唯一，均不重发写入请求", async () => {
  const item = { id: "a", name: "旅行", color: "#bb8822" };
  const another = { ...item, id: "b" };
  for (const { api, calls } of [
    mock({ json: [] }, { status: 201 }, { json: [item, another] }),
    mock({ json: [] }, { json: { id: "a" } }, { json: [another] }),
    mock({ json: [] }, { json: { id: "a" } }, { status: 500 }),
    mock({ json: [] }, { status: 201 }, { json: [{ ...item, color: "#000000" }] }),
    mock({ json: [] }, { status: 500 }),
    mock({ json: [] }),
  ]) {
    await assert.rejects(api.createProject("旅行", "#bb8822"), /避免重复创建/);
    assert.equal(calls.filter(c => c.method === "POST").length, 1);
  }
  const { api, calls } = mock({ json: [item] }, { json: { ...another, name: "新名" } }, { json: [item] });
  await assert.rejects(api.updateProject(item, "新名"), /修改结果未确认/);
  assert.deepEqual(calls.map(c => c.method), ["GET", "POST", "GET"]);
});

test("清单创建遭遇断线或权限拒绝时，保留明确错误并避免外泄服务端内容和凭据", async () => {
  const offline = new DidaApi("private-token", async options => {
    if (options.method === "GET") return { status: 200, text: "[]" };
    throw new Error(options.headers.Authorization);
  });
  await assert.rejects(offline.createProject("测试"), e =>
    e instanceof DidaApiError && e.message.includes("核对") && !e.message.includes("private-token"));
  const { api } = mock({ json: [] }, { status: 403, json: { message: "sensitive" } });
  await assert.rejects(api.createProject("测试"), e =>
    e instanceof DidaApiError && e.status === 403 && !e.message.includes("sensitive"));
});

test("全天按指定时区往返，夏令时切换日的结束时间按当地午夜换算", () => {
  const zone = "America/New_York";
  for (const [value, wire] of [
    ["2026-03-08", "2026-03-08T05:00:00+0000"],
    ["2026-03-09", "2026-03-09T04:00:00+0000"],
    ["2026-11-01", "2026-11-01T04:00:00+0000"],
    ["2026-11-02", "2026-11-02T05:00:00+0000"],
  ]) {
    assert.equal(toDidaDate(value, true, zone), wire);
    assert.equal(fromDidaDate(wire, true, zone), value);
  }
  const local = "2026-04-01T10:05";
  const instant = toDidaDate(local, false, zone);
  assert.equal(fromDidaDate(instant, false, zone), local);
  assert.equal(fromDidaDate(null, false, zone), "");
  assert.equal(fromDidaDate(sample.startDate, true, "GMT+08:00"), "2026-11-01");
  assert.equal(toDidaDate("2026-11-01", true, "UTC+8"), "2026-10-31T16:00:00+0000");
  assert.throws(() => toDidaDate("2026-02-30", true, zone));
});

test("只改截止时间不回写精确到秒的开始时间", async () => {
  const raw = { ...sample, startDate: "2026-10-31T16:00:34.000+0000", isAllDay: false };
  const { api, calls } = mock({ json: raw }, { json: { ...raw, dueDate: null } });
  const task = (await api.get("p1", "first"))!;
  await api.update({ ...task, dueDate: "" });
  const body = JSON.parse(calls[1].body!);
  assert.equal(body.dueDate, null);
  assert.equal(body.startDate, undefined);
});

test("空收集箱可通过 project 元数据获取具体清单 ID", async () => {
  const raw = { ...sample, projectId: "inbox8383" };
  const { api, calls } = mock(
    { json: { project: { id: "inbox8383" }, tasks: [] } },
    { json: raw },
  );
  assert.deepEqual(await api.tasks("inbox"), []);
  assert.equal((await api.get("inbox", "first"))?.projectId, "inbox");
  assert.ok(calls[1].url.endsWith("/project/inbox8383/task/first"));
});

test("改清单任务标题和描述只提交变化的字段，提醒和子项保留在服务端", async () => {
  const raw = { ...sample, kind: "CHECKLIST", desc: "计划", items: [{ id: "child", title: "条目", status: 1 }] };
  const { api, calls } = mock(
    { json: { tasks: [raw] } },
    { json: { ...raw, title: "讨论", desc: "新计划" } },
  );
  const [task] = await api.tasks("p1");
  assert.equal(task.content, "计划");
  task.title = "讨论";
  task.content = "新计划";
  const result = await api.update(task);
  assert.equal(result.content, "新计划");
  assert.equal(calls[1].url, "https://api.dida365.com/open/v1/task/first");
  assert.deepEqual(JSON.parse(calls[1].body!), { id: "first", projectId: "p1", title: "讨论", desc: "新计划" });
  await api.update(result);
  assert.equal(calls.length, 2);
});

test("清除日期与标签时发送空值，更新返回空响应时复查", async () => {
  const { api, calls } = mock(
    { json: sample },
    { status: 201 },
    { json: { ...sample, startDate: null, dueDate: null, tags: [], repeatFlag: "" } },
  );
  const task = await api.get("p1", "first");
  assert.ok(task);
  const result = await api.update({ ...task, startDate: "", dueDate: "", tags: [], repeatFlag: "" });
  assert.equal(result.startDate, "");
  assert.deepEqual(JSON.parse(calls[1].body!), {
    id: "first", projectId: "p1", startDate: null, dueDate: null, tags: [], repeatFlag: "",
    timeZone: "Asia/Shanghai", isAllDay: true,
  });
  assert.equal(calls[2].method, "GET");
});

test("创建仅发送云端可写属性，不能把临时 ID 或完成状态发给创建接口", async () => {
  const { api, calls } = mock({ json: sample }, { json: sample }, { status: 201 });
  const task = (await api.get("p1", "first"))!;
  const draft: Task = { ...task, id: "local-123", status: 2 };
  const result = await api.create(draft);
  assert.equal(result.id, "first");
  const body = JSON.parse(calls[1].body!);
  assert.equal(body.startDate, "2026-10-31T16:00:00+0000");
  assert.equal(body.id, undefined);
  assert.equal(body.status, undefined);
  assert.equal(calls[1].headers["Content-Type"], "application/json");
  await assert.rejects(api.create(draft), /避免重复提交/);
  assert.equal(calls.length, 3);
});

test("移动走单独接口，复查目标清单后仍然能按变化更新", async () => {
  const moved = { ...sample, projectId: "p2" };
  const { api, calls } = mock(
    { json: sample }, { json: [{ id: "first", etag: "new" }] }, { json: moved }, { json: { ...moved, priority: 5 } },
  );
  await api.get("p1", "first");
  const next = await api.move("p1", "p2", "first");
  assert.equal(next.projectId, "p2");
  assert.deepEqual(JSON.parse(calls[1].body!), [{ fromProjectId: "p1", toProjectId: "p2", taskId: "first" }]);
  assert.ok(calls[2].url.endsWith("/project/p2/task/first"));
  await api.update({ ...next, priority: 5 });
  assert.deepEqual(JSON.parse(calls[3].body!), { id: "first", projectId: "p2", priority: 5 });
});

test("整组移动只提交一次，收集箱转换为真实 ID，201 空响应也要逐项回读", async () => {
  const parent = { ...sample, projectId: "inbox9090" };
  const child = { ...parent, id: "second", parentId: "first", status: 2 };
  const { api, calls } = mock(
    { json: { project: { id: "inbox9090" }, tasks: [] } },
    { status: 201 }, { json: parent }, { json: child },
    { json: [{ id: "first" }, { id: "second" }] }, { json: sample }, { json: { ...child, projectId: "p1" } },
  );
  await api.tasks("inbox");
  const ids = ["first", "second"];
  const received = await api.moveMany("p1", "inbox", ids);
  assert.deepEqual(received.map(t => [t.id, t.projectId, t.parentId, t.status]), [
    ["first", "inbox", undefined, 0], ["second", "inbox", "first", 2],
  ]);
  await api.moveMany("inbox", "p1", ids);
  assert.deepEqual(calls.map(call => call.method), ["GET", "POST", "GET", "GET", "POST", "GET", "GET"]);
  assert.deepEqual(JSON.parse(calls[1].body!), ids.map(taskId => ({ fromProjectId: "p1", toProjectId: "inbox9090", taskId })));
  assert.deepEqual(JSON.parse(calls[4].body!), ids.map(taskId => ({ fromProjectId: "inbox9090", toProjectId: "p1", taskId })));
  assert.ok(calls[1].url.endsWith("/task/move"));
  assert.ok(calls[3].url.endsWith("/project/inbox9090/task/second"));
});

test("批量移动预检全部 ID，部分回读失败或仍在原清单不重发", async () => {
  for (const last of [{ status: 404 }, { json: { ...sample, id: "second" } }]) {
    const { api, calls } = mock({ status: 201 }, { json: { ...sample, projectId: "p2" } }, last);
    for (const ids of [["first", "first"], ["first", "bad/id"]]) {
      await assert.rejects(api.moveMany("p1", "p2", ids), /ID/);
    }
    assert.equal(calls.length, 0);
    await assert.rejects(api.moveMany("p1", "p2", ["first", "second"]), /核实任务移动/);
    assert.deepEqual(calls.map(call => call.method), ["POST", "GET", "GET"]);
  }
});

test("已完成查询按 200 条上限拆分，区间首尾包含，去重并排除笔记", async () => {
  const done = { ...sample, status: 2 };
  const { api, calls } = mock(
    { json: Array(200).fill(done) },
    { json: [done, { kind: "NOTE" }] },
    { json: [done, { ...done, id: "second" }] },
  );
  const tasks = await api.completed(new Date("2026-12-01T00:00Z"), new Date("2026-12-03T00:00Z"));
  assert.deepEqual(tasks.map(task => task.id), ["first", "second"]);
  assert.ok(calls.every(c => c.method === "POST" && c.url.endsWith("/task/completed")));
  assert.equal(JSON.parse(calls[1].body!).endDate, "2026-12-02T00:00:00.000+0000");
  assert.equal(JSON.parse(calls[2].body!).startDate, "2026-12-02T00:00:00.001+0000");
});

test("历史查询最多跨 30 天，毫秒边界完整覆盖且不为 30 天整倍数多发请求", async () => {
  const day = 86400000;
  const start = Date.parse("2024-02-28T05:05:06.789Z");
  for (const span of [0, 7 * day, 30 * day, 30 * day + 1, 90 * day, 180 * day, 365 * day, 730 * day]) {
    const calls: [number, number][] = [];
    const api = new DidaApi("fake", async request => {
      const { startDate, endDate } = JSON.parse(request.body!);
      calls.push([Date.parse(startDate), Date.parse(endDate)]);
      return { status: 200, text: "[]" };
    });
    await api.completed(new Date(start), new Date(start + span));
    assert.equal(calls.length, Math.max(1, Math.ceil(span / (30 * day))));
    let next = start;
    for (const [from, to] of calls) {
      assert.equal(from, next);
      assert.ok(to >= from && to - from <= 30 * day);
      next = to + 1;
    }
    assert.equal(next, start + span + 1);
  }
});

test("跨月历史查询中间一段满 200 条继续细分，跨段同一任务仅保留最新记录", async () => {
  const start = Date.parse("2026-01-01T12:34:56.234Z");
  const span = 30 * 86400000;
  const row = (ms: number, id: string) => ({
    ...sample, id, status: 2, title: String(ms), completedTime: new Date(ms).toISOString(),
  });
  const data = [
    row(start, "first"), row(start + span - 1, "repeat"), row(start + span, "month2"),
    ...Array.from({ length: 202 }, (_, i) => row(start + span + (i + 1) * 10000000, "done-" + i)),
    row(start + 2 * span - 1, "month2end"), row(start + 2 * span, "repeat"), row(start + 3 * span, "last"),
  ];
  const calls: number[] = [];
  const api = new DidaApi("fake", async request => {
    const { startDate, endDate } = JSON.parse(request.body!);
    const rows = data.filter(d => Date.parse(d.completedTime) >= Date.parse(startDate) && Date.parse(d.completedTime) <= Date.parse(endDate));
    calls.push(rows.length);
    return { status: 200, text: JSON.stringify(rows.slice(0, 200)) };
  });
  const result = await api.completed(new Date(start), new Date(start + 3 * span));
  assert.equal(calls.length, 5);
  assert.equal(calls[1], 204);
  assert.deepEqual(result.map(t => t.id), [...new Set(data.map(t => t.id))]);
  assert.equal(result.find(t => t.id === "repeat")?.title, String(start + 2 * span));
});

test("同一毫秒达到 200 条或任意分段异常时拒绝返回不完整历史", async () => {
  const start = new Date("2026-01-01T00:00:00.123Z");
  const end = new Date("2026-04-01T00:00:00.123Z");
  const { api, calls } = mock(
    { json: Array(200).fill({ ...sample, status: 2 }) },
    { json: [{ ...sample, status: 2 }] }, { status: 429 },
  );
  await assert.rejects(api.completed(end, start), /区间无效/);
  await assert.rejects(api.completed(start, start), /同一时刻/);
  await assert.rejects(api.completed(start, end), /429/);
  assert.equal(calls.length, 3);
});

test("仅将单任务查询的 404 解释成缺失，鉴权错误和异常响应不吞掉、不泄露凭据", async () => {
  const { api } = mock({ status: 404 }, { status: 401 }, { status: 403 }, { json: {} });
  assert.equal(await api.get("p1", "first"), null);
  await assert.rejects(api.get("p1", "first"), e => e instanceof DidaApiError && e.status === 401);
  await assert.rejects(api.get("p1", "first"), e => e instanceof DidaApiError && e.status === 403);
  await assert.rejects(api.tasks("p1"), /未返回/);
  const offline = new DidaApi("private-token", async () => { throw new Error("Bearer private-token"); });
  await assert.rejects(offline.projects(), e => e instanceof DidaApiError && !e.message.includes("private-token"));
  await assert.rejects(offline.get("..", "first"), /ID 无效/);
});

test("父任务来自 parentId，解除关系发送空串，不影响其他字段", async () => {
  const { api, calls } = mock(
    { json: { ...sample, parentId: "parent1" } },
    { json: { ...sample, parentId: "parent2" } },
    { json: { ...sample, parentId: "" } },
  );
  const child = (await api.get("p1", "first"))!;
  assert.equal(child.parentId, "parent1");
  const moved = await api.update({ ...child, parentId: "parent2" });
  assert.equal(moved.parentId, "parent2");
  assert.equal((await api.update({ ...moved, parentId: undefined })).parentId, undefined);
  assert.deepEqual(calls.slice(1).map(c => JSON.parse(c.body!)), [
    { id: "first", projectId: "p1", parentId: "parent2" },
    { id: "first", projectId: "p1", parentId: "" },
  ]);
});

test("已知父级形成环、跨清单或仍是本地草稿时拒绝写入", async () => {
  const { api, calls } = mock({ json: { tasks: [
    sample,
    { ...sample, id: "parent", parentId: "first" },
    { ...sample, id: "other", projectId: "p2" },
  ] } });
  const [task] = await api.tasks("p1");
  await assert.rejects(api.update({ ...task, parentId: "first" }), /自己/);
  await assert.rejects(api.update({ ...task, parentId: "parent" }), /自己/);
  await assert.rejects(api.update({ ...task, parentId: "other" }), /同一清单/);
  await assert.rejects(api.create({ ...task, parentId: "local-1" }), /先同步/);
  assert.equal(calls.length, 1);
});

test("单条创建未采纳父任务时，复查后只补写已分配 ID 的父级并读回", async () => {
  const { api, calls } = mock({ json: sample }, { json: { ...sample, id: "child" } },
    { json: { ...sample, id: "child" } },
    { json: { id2etag: { child: "rev2" }, id2error: {} } },
    { json: { ...sample, id: "child", parentId: "first" } });
  const parent = (await api.get("p1", "first"))!;
  const child = await api.create({ ...parent, id: "local-draft", parentId: "first" });
  assert.equal(child.id, "child");
  assert.equal(child.parentId, "first");
  assert.equal(JSON.parse(calls[1].body!).parentId, "first");
  assert.equal(calls.filter(c => c.url.endsWith("/task")).length, 1);
  assert.equal(calls[3].url.endsWith("/task/batch"), true);
  assert.deepEqual(JSON.parse(calls[3].body!), { update: [{ id: "child", projectId: "p1", parentId: "first" }] });
  assert.equal(calls[4].method, "GET");
});

test("写入后父级被其他设备改动，不强行补写关系", async () => {
  const { api, calls } = mock(
    { json: { ...sample, parentId: "parent1" } },
    { json: { ...sample, parentId: "parent1" } },
    { json: { ...sample, parentId: "other" } },
  );
  const child = (await api.get("p1", "first"))!;
  const result = await api.update({ ...child, parentId: "parent2" });
  assert.equal(result.parentId, "other");
  assert.deepEqual(calls.map(c => c.method), ["GET", "POST", "GET"]);
});

test("创建已获得 ID 后字段有差异或复查断线均不会遗失真实 ID", async () => {
  const { api, calls } = mock({ json: sample },
    { json: { ...sample, id: "child", content: "" } }, { status: 500 },
    { json: { id: "child2" } }, { status: 500 });
  const draft = { ...(await api.get("p1", "first"))!, id: "local-1" };
  const result = await api.create(draft);
  assert.equal(result.id, "child");
  assert.equal(result.content, "");
  await assert.rejects(api.create(draft), e => e instanceof DidaApiError && e.createdId === "child2");
  assert.deepEqual(calls.map(c => c.method), ["GET", "POST", "GET", "POST", "GET"]);
});

test("清单项按 ID 编辑、删除、完成、新增，保留原始时区、提醒和顺序", async () => {
  const original = { id: "a", title: "买票", status: 0, startDate: "2026-12-21T00:00:00+0800",
    timeZone: "Asia/Shanghai", isAllDay: true, sortOrder: 17, reminders: ["alarm"] };
  const done = { id: "b", title: "收拾行李", status: 1, completedTime: "2026-12-12T11:20:23+0800" };
  const raw = { ...sample, kind: "CHECKLIST", desc: "旅行计划", items: [original, done, { id: "c", title: "取消", status: 0 }] };
  const updated = { ...raw, items: [{ ...original, title: "买车票", status: 1 },
    { ...done, completedTime: null, status: 0 }, { id: "d", title: "订房", status: 0 }] };
  const { api, calls } = mock({ json: raw }, { json: updated }, { json: { ...updated, items: [] } });
  const task = (await api.get("p1", "first"))!;
  assert.equal(task.items?.[0].startDate, original.startDate);
  assert.equal(task.items?.[1].completedTime, done.completedTime);
  task.items![0].title = "买车票";
  task.items![0].status = 1;
  task.items![1].status = 0;
  task.items![2] = { id: "local-d", title: "订房", status: 0 };
  const result = await api.update(task);
  assert.equal(result.items?.[2].id, "d");
  const payload = JSON.parse(calls[1].body!);
  assert.deepEqual(Object.keys(payload).sort(), ["id", "items", "projectId"]);
  const [a, b, added] = payload.items;
  assert.match(a.completedTime, /T\d{2}:\d{2}:\d{2}\+0000$/);
  assert.deepEqual(a, { ...original, title: "买车票", status: 1, completedTime: a.completedTime });
  assert.deepEqual(b, { ...done, status: 0, completedTime: null });
  assert.deepEqual(added, { title: "订房", status: 0 });
  const empty = await api.update({ ...result, items: [] });
  assert.equal(empty.items, undefined);
  assert.deepEqual(JSON.parse(calls[2].body!).items, []);
});

test("文本任务添加首项时转为 CHECKLIST 并复制描述，创建时剔除本地项 ID", async () => {
  const saved = { ...sample, kind: "CHECKLIST", desc: sample.content, items: [{ id: "item1", title: "查数据", status: 0 }] };
  const { api, calls } = mock({ json: { ...sample, kind: "TEXT" } }, { json: saved }, { json: { ...saved, id: "new" } });
  const task = (await api.get("p1", "first"))!;
  const next = { ...task, items: [{ id: "local-item1", title: "查数据", status: 0 }] };
  await api.update(next);
  await api.create({ ...next, id: "local-task" });
  for (const call of calls.slice(1)) {
    const body = JSON.parse(call.body!);
    assert.equal(body.kind, "CHECKLIST");
    assert.equal(body.desc, sample.content);
    assert.equal(body.content, undefined);
    assert.deepEqual(body.items, [{ title: "查数据", status: 0 }]);
  }
});

test("不把显式清空的描述替换成另一字段的旧数据", async () => {
  const { api } = mock({ json: { tasks: [
    { ...sample, kind: "CHECKLIST", desc: "" },
    { ...sample, kind: "TEXT", content: "", desc: "旧值" },
    { ...sample, content: undefined, desc: "旧客户端留下的描述" },
  ] } });
  const tasks = await api.tasks("p1");
  assert.deepEqual(tasks.map(task => task.content), ["", "", "旧客户端留下的描述"]);
});

test("只有明确完成的删除响应允许执行后续本地文件策略", async () => {
  const { api, calls } = mock({ status: 202 }, { json: false }, { status: 404 },
    { status: 200 }, { status: 201 }, { status: 204 });
  await assert.rejects(api.remove("p1", "first"), /尚未确认删除/);
  await assert.rejects(api.remove("p1", "first"), /删除结果不明确/);
  await assert.rejects(api.remove("p1", "first"), /404/);
  for (let index = 0; index < 3; index++) await api.remove("p1", "first");
  assert.ok(calls.every(call => call.method === "DELETE" && call.url.endsWith("/project/p1/task/first")));
});
