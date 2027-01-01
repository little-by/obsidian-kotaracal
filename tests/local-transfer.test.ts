import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCAL_INBOX } from "../src/features";
import { finishLocalTransfers, localSources, stageLocalTransfer, transferEntries } from "../src/local-transfer";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";
import { didaScope } from "../src/routing";
import { SyncEngine, type State } from "../src/sync";
import type { Project, Task } from "../src/model";

function setup() {
  const workspace = localWorkspace(undefined, true);
  const { state } = workspace;
  const projects: Project[] = [{ id: "inbox", name: "收集箱" }, { id: "office", name: "工作" }];
  const cloud = new Map<string, Task>();
  const created: string[] = [];
  const one = { id: "local:one", name: "阅读", color: "#7722aa" };
  const two = { id: "local:two", name: "观影" };
  const parent = { ...draft(one.id, "2026-12-10"), title: "图书", status: 2 };
  const child = { ...draft(one.id, ""), title: "短评", parentId: parent.id };
  const movie = { ...draft(two.id, ""), title: "影片" };
  const local = { ...draft(LOCAL_INBOX, ""), title: "私人" };
  state.didaInbox = "inbox";
  state.syncMethod = "dida";
  state.didaProjectIds = ["office"];
  state.projects.push(one, two, ...projects);
  state.entries = [{ task: child }, { task: movie }, { task: parent }, { task: local }];
  state.defaultProject = one.id;
  const api = {
    identifyInbox: async () => "inbox",
    projects: async () => [...projects],
    createProject: async (name: string, color?: string) => {
      const project = { id: "p" + projects.length, name, color };
      projects.push(project);
      return project;
    },
    tasks: async (project: string) => [...cloud.values()].filter(task => task.projectId === project && !task.status),
    completed: async () => [...cloud.values()].filter(task => task.status),
    create: async (task: Task) => {
      created.push(task.title);
      const row = { ...task, status: 0, id: "remote-" + created.length };
      cloud.set(row.id, row);
      return row;
    },
    get: async (_project: string, id: string) => cloud.get(id) ?? null,
    complete: async (_project: string, id: string) => { cloud.get(id)!.status = 2; },
    move: async () => assert.fail("A transfer should not move a remote task"),
    update: async () => assert.fail("A transfer should not overwrite remote tasks"),
  };
  const persist = async (candidate: State) => { structuredClone(workspace.cache(candidate)); };
  async function run(value = state) {
    const { scoped, publish } = didaScope(value);
    await new SyncEngine(scoped, api, async () => { publish(); }).sync();
    publish();
    finishLocalTransfers(value);
  }
  return { workspace, state, one, two, projects, cloud, api, created, run, persist };
}

test("本地 CCF 迁移到滴答同名清单后仍跟踪原截稿轮次", async () => {
  const { state, api, run, one, persist } = setup();
  one.name = "CCF";
  const tracked = state.entries.find(e => e.task.title === "图书")!;
  tracked.ccfFollow = {
    project: one.id, start: tracked.task.startDate,
    target: { id: "conf/test", year: 2026, deadline: tracked.task.startDate, link: "https://example.org", zone: "" },
  };
  await stageLocalTransfer(state, { sources: [one.id], target: null }, api, persist);
  await run();
  const moved = state.entries.find(e => e.task.title === "图书")!;
  assert.equal(moved.ccfFollow?.project, moved.task.projectId);
  assert.notEqual(moved.task.projectId, one.id);
  assert.deepEqual(moved.ccfFollow?.target, tracked.ccfFollow.target);
  assert.ok(!moved.migratingFrom);
});

test("迁移新建同名清单，父子及完成状态跟随，已选范围只增加新目标，重载不会重复提交", async () => {
  const { state, workspace, api, run, created, cloud, one, two, persist } = setup();
  await stageLocalTransfer(state, { sources: [one.id, two.id], target: null }, api, persist);
  assert.deepEqual(state.didaProjectIds, ["office", "p2", "p3"]);
  assert.ok(state.projects.some(p => p.id === one.id));
  assert.deepEqual(localSources(state).map(p => p.id), [LOCAL_INBOX]);
  const loaded = localWorkspace(structuredClone(workspace.cache()), true);
  await run(loaded.state);
  assert.deepEqual(created.sort(), ["图书", "影片", "短评"]);
  const tasks = [...cloud.values()];
  const parent = tasks.find(t => t.title === "图书")!;
  assert.equal(parent.status, 2);
  assert.equal(tasks.find(t => t.title === "短评")?.parentId, parent.id);
  assert.equal(loaded.state.defaultProject, "p2");
  assert.equal(loaded.state.projects.find(p => p.id === "p2")?.color, one.color);
  assert.ok(!loaded.state.projects.some(p => [one.id, two.id].includes(p.id)));
  assert.equal(loaded.state.entries.length, 4);
  assert.ok(loaded.state.entries.every(e => !e.migratingFrom));
  await run(localWorkspace(structuredClone(loaded.cache()), true).state);
  assert.equal(created.length, 3);
});

test("合并到已有清单不删除笔记，不漏收未确认的新任务，隐藏内置收件箱后可重载", async () => {
  const { state, workspace, api, run, created, two, persist } = setup();
  state.defaultProject = LOCAL_INBOX;
  await stageLocalTransfer(state, { sources: [LOCAL_INBOX, two.id], target: "office" }, api, persist);
  const queued = state.entries.find(e => e.migratingFrom === LOCAL_INBOX)!;
  queued.path = "local.md";
  state.entries.push({ task: { ...draft(two.id, ""), title: "未勾选的新增任务" } });
  await run();
  assert.ok(state.projects.some(p => p.id === LOCAL_INBOX), "未确认笔记回写时不移除原清单");
  queued.written = queued.task;
  finishLocalTransfers(state);
  assert.equal(state.defaultProject, "office");
  assert.equal(queued.path, "local.md");
  assert.deepEqual(created.sort(), ["影片", "私人"]);
  assert.ok(state.projects.some(p => p.id === two.id));
  const loaded = localWorkspace(structuredClone(workspace.cache()), true).state;
  assert.ok(!loaded.projects.some(p => p.id === LOCAL_INBOX));
  assert.ok(loaded.entries.some(e => e.task.title === "未勾选的新增任务" && e.task.projectId === two.id));
});

test("拒绝未选目标、同名、写盘失败和非本地来源，既不丢失本地记录也不上传任务", async () => {
  const { state, one, two, projects, api, persist, created } = setup();
  const original = structuredClone(state);
  await assert.rejects(stageLocalTransfer(state, { sources: [one.id], target: "inbox" }, api, persist), /开启同步/);
  await assert.rejects(stageLocalTransfer(state, { sources: ["office"], target: "office" }, api, persist), /本地/);
  await assert.rejects(stageLocalTransfer(state, { sources: [one.id], target: "office" }, api,
    async () => { throw new Error("disk full"); }), /disk full/);
  projects.push({ id: "another", name: two.name });
  await assert.rejects(stageLocalTransfer(state, { sources: [one.id, two.id], target: null }, api, persist), /同名/);
  assert.equal(projects.length, 3);
  assert.deepEqual(state, original);
  assert.deepEqual(created, []);
});

test("提交结果未知时保留本地来源，重载后不自动重发", async () => {
  const { state, workspace, two, api, persist, run } = setup();
  await stageLocalTransfer(state, { sources: [two.id], target: "office" }, api, persist);
  let attempts = 0;
  api.create = async () => { attempts++; throw new Error("timeout"); };
  await run();
  const resumed = localWorkspace(structuredClone(workspace.cache()), true).state;
  await run(resumed);
  assert.equal(attempts, 1);
  assert.equal(resumed.entries.find(e => e.migratingFrom === two.id)?.sending, "create");
  assert.ok(resumed.projects.some(p => p.id === two.id));
});

test("逐份匹配可同时合并、新建、保留本地，重载后默认位置与子任务跟随各自的目标", async () => {
  const { state, workspace, one, two, api, persist, run, cloud } = setup();
  const choice = { sources: [one.id, two.id], target: null, targets: { [one.id]: "office", [two.id]: null } };
  assert.equal(transferEntries(state, choice).length, 3);
  await stageLocalTransfer(state, choice, api, persist);
  const loaded = localWorkspace(structuredClone(workspace.cache()), true);
  await run(loaded.state);
  assert.deepEqual(loaded.state.didaProjectIds, ["office", "p2"]);
  assert.equal(loaded.state.defaultProject, "office");
  const tasks = [...cloud.values()];
  const book = tasks.find(t => t.title === "图书")!;
  assert.equal(book.projectId, "office");
  assert.equal(book.status, 2);
  assert.equal(tasks.find(t => t.title === "短评")?.parentId, book.id);
  assert.equal(tasks.find(t => t.title === "影片")?.projectId, "p2");
  assert.equal(tasks.length, 3);
  assert.deepEqual(localSources(loaded.state).map(p => p.id), [LOCAL_INBOX]);
  await run(localWorkspace(structuredClone(loaded.cache()), true).state);
  assert.equal(cloud.size, 3);
});

test("逐份匹配可将多个来源合并到同一个目标，原清单移除后不保留多个绑定", async () => {
  const { state, one, two, api, persist, run, cloud } = setup();
  await stageLocalTransfer(state, {
    sources: [one.id, two.id], target: null, targets: { [one.id]: "office", [two.id]: "office" },
  }, api, persist);
  await run();
  assert.equal([...cloud.values()].filter(t => t.projectId === "office").length, 3);
  assert.equal(state.projects.filter(p => p.id === "office").length, 1);
  assert.ok(!state.projects.some(p => p.id === one.id || p.id === two.id));
  assert.ok(state.entries.every(e => !e.migratingFrom));
});

test("空本地收件箱可手动并入滴答，空清单不触发每次同步询问", async () => {
  const { state, workspace, api, persist, created } = setup();
  state.entries = [];
  state.didaProjectIds = undefined;
  state.defaultProject = LOCAL_INBOX;
  assert.equal(localSources(state).length, 0);
  assert.ok(localSources(state, true).some(p => p.id === LOCAL_INBOX));
  await stageLocalTransfer(state, {
    sources: [LOCAL_INBOX], target: null, targets: { [LOCAL_INBOX]: "inbox" },
  }, api, persist);
  const loaded = localWorkspace(structuredClone(workspace.cache()), true).state;
  assert.equal(loaded.defaultProject, "inbox");
  assert.ok(!loaded.projects.some(p => p.id === LOCAL_INBOX));
  assert.equal(loaded.localInboxHidden, true);
  assert.deepEqual(created, []);
});

test("任一目标已暂停、遗漏、被替换或同名时在第一次建单和写盘前终止整份方案", async () => {
  const { state, one, two, projects, api } = setup();
  const original = structuredClone(state);
  const persist = async () => assert.fail("方案未全部验证前不可落盘");
  const move = (targets: Record<string, string | null>) => stageLocalTransfer(state, {
    sources: [one.id, two.id], target: null, targets,
  }, api, persist);
  await assert.rejects(move({ [one.id]: null }), /本地清单已变化/);
  await assert.rejects(move({ [one.id]: null, [two.id]: "inbox" }), /开启同步/);
  await assert.rejects(move({ [one.id]: null, [two.id]: LOCAL_INBOX }), /开启同步/);
  projects[1] = { ...projects[1], name: "改名" };
  await assert.rejects(move({ [one.id]: null, [two.id]: "office" }), /目标清单已变化/);
  projects[1] = { ...projects[1], name: two.name };
  await assert.rejects(move({ [one.id]: null, [two.id]: null }), /同名/);
  assert.equal(projects.length, 2);
  assert.deepEqual(state, original);
});

test("部分落盘后中断，只恢复已确认的清单，未确认的新清单重试也不会重复创建", async () => {
  const { state, one, two, workspace, api, run, persist, created, projects } = setup();
  let checkpoint = 0;
  await assert.rejects(stageLocalTransfer(state, {
    sources: [one.id, two.id], target: null, targets: { [one.id]: "office", [two.id]: null },
  }, api, async next => {
    if (++checkpoint === 2) throw new Error("disk full");
    await persist(next);
  }), /disk full/);
  const loaded = localWorkspace(structuredClone(workspace.cache()), true).state;
  await run(loaded);
  assert.deepEqual(created.sort(), ["图书", "短评"]);
  assert.ok(localSources(loaded).some(p => p.id === two.id));
  await assert.rejects(stageLocalTransfer(loaded, { sources: [two.id], target: null }, api, persist), /同名/);
  assert.equal(projects.length, 3);
});

test("逐份匹配拒绝跨清单的父子任务，核验期间新增的任务留在本地", async () => {
  const { state, one, two, projects, api, run, persist, created } = setup();
  const choice = { sources: [one.id], target: null, targets: { [one.id]: "office" } };
  const movie = state.entries.find(e => e.task.projectId === two.id)!;
  movie.task.parentId = state.entries.find(e => e.task.projectId === one.id)!.task.id;
  assert.throws(() => transferEntries(state, choice), /父子/);
  delete movie.task.parentId;
  api.projects = async () => {
    state.entries.push({ task: { ...draft(one.id, ""), title: "核验后新增" } });
    api.projects = async () => [...projects];
    return [...projects];
  };
  await stageLocalTransfer(state, choice, api, persist);
  await run();
  assert.deepEqual(created.sort(), ["图书", "短评"]);
  assert.ok(state.entries.some(e => e.task.title === "核验后新增" && e.task.projectId === one.id));
  assert.equal(state.defaultProject, one.id);
  assert.ok(state.projects.some(p => p.id === one.id));
});
