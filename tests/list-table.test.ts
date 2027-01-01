import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { setLanguage } from "../src/i18n";
import { listTable } from "../src/list-table";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";
import { withDav } from "../src/routing";
import type { State } from "../src/sync";
import { ApprovalCancelled } from "../src/upload-review";

function fixture(t: TestContext, connected = true, options: Partial<Parameters<typeof listTable>[3]> = {},
  method: State["syncMethod"] = "dida") {
  const { window } = new JSDOM("<body></body>");
  t.after(() => { window.close(); setLanguage("zh"); });
  const { state } = localWorkspace(undefined, true);
  state.syncMethod = method;
  state.davLists = [{ id: "dav:01", name: "Shared", kind: "webdav", enabled: false, host: "example.org", identity: "1" }];
  if (method !== "dida") {
    state.projects.push({ id: "local:tasks", name: "Local" });
    state.davLists.push({ id: "dav:02", name: "Calendar", kind: "caldav", enabled: true, host: "example.org", identity: "2" });
  }
  state.projects = withDav([...state.projects,
    { id: "inbox", name: "Inbox" }, { id: "p1", name: "<a>Work</a>" }, { id: "p2", name: "Detached" }], state.davLists);
  state.didaDetachedIds = ["p2"];
  state.didaProjectIds = ["inbox"];
  state.entries = [{ task: draft("p1", "") }, { task: draft("p1", ""), cleanup: "archive" }];
  const calls: unknown[] = [];
  const root = listTable(window.document.body, state, connected, {
    binding: async (id, restore) => { calls.push(["binding", id, restore]); },
    mode: async (id, sync) => { calls.push(["mode", id, sync]); },
    merge: async ids => { calls.push(["merge", ...ids]); },
    refresh: () => { calls.push("refresh"); },
    canSync: id => connected || id.startsWith("dav:"),
    canMerge: id => !id.startsWith("dav:"),
    ...options,
  });
  const pick = (id: string) => root.querySelector<HTMLInputElement>('.kc-list-pick[value="' + id + '"]')!;
  const mode = (id: string) => root.querySelector<HTMLSelectElement>('.kc-list-mode[data-id="' + id + '"]')!;
  const change = (id: string, value: string) => {
    const select = mode(id);
    select.value = value;
    select.dispatchEvent(new window.Event("change"));
  };
  const all = root.querySelector<HTMLInputElement>(".kc-list-all")!;
  const merge = root.querySelector<HTMLButtonElement>(".kc-list-merge")!;
  return { root, calls, pick, mode, change, all, merge };
}
const idle = () => new Promise<void>(resolve => setImmediate(resolve));

test("List rows leave scrolling to the settings page and keep merge controls in the sticky header", t => {
  const { root, merge } = fixture(t);
  const doc = root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = readFileSync(new URL("../src/list-table.css", import.meta.url), "utf8");
  doc.head.append(style);
  const css = (el: Element) => doc.defaultView!.getComputedStyle(el);
  for (let el: HTMLElement | null = root.querySelector("table"); el && root.contains(el); el = el.parentElement) {
    const rule = css(el);
    assert.doesNotMatch(rule.overflowY || rule.overflow, /auto|scroll|hidden/);
    assert.doesNotMatch(rule.overscrollBehaviorY || rule.overscrollBehavior || "", /contain|none/);
  }
  assert.equal(css(merge.closest("th")!).position, "sticky");
});

test("清单表逐行显示来源、模式和本地任务数，合并勾选独立于同步范围", async t => {
  const { root, calls, pick, mode, all, merge } = fixture(t);
  assert.equal(root.querySelectorAll("tbody tr").length, 5);
  assert.deepEqual([...root.querySelectorAll(".kc-mode-guide dt")].map(item => item.textContent),
    ["同步", "暂停同步", "仅本地（云端删除）"]);
  assert.match(root.querySelector(".kc-mode-pause dd")!.textContent!, /两边都不删/);
  assert.match(root.querySelector(".kc-mode-delete dd")!.textContent!, /本机保留.*滴答删除/);
  assert.equal(pick("p2"), null);
  assert.equal(root.querySelector("a"), null);
  assert.equal(pick("p1").closest("tr")!.querySelector(".kc-list-size")!.textContent, "1");
  assert.match(pick("dav:01").closest("tr")!.textContent!, /WebDAV/);
  assert.equal(mode("local:inbox").value, "local");
  assert.equal(mode("inbox").value, "sync");
  assert.equal(mode("p1").value, "pause");
  assert.equal(mode("dav:01").value, "pause");
  assert.equal(pick("dav:01").disabled, true);
  assert.equal(merge.closest("th")?.previousElementSibling, all.closest("th"));
  assert.equal(merge.closest("thead"), root.querySelector("table thead"));
  const count = merge.querySelector(".kc-list-count")!;
  assert.equal(count.textContent, "");
  assert.equal(merge.disabled, true);
  pick("inbox").click();
  assert.equal(merge.disabled, false);
  assert.equal(count.textContent, "1");
  assert.equal(merge.classList.contains("mod-cta"), true);
  assert.equal(all.indeterminate, true);
  all.click();
  assert.equal(count.textContent, "3");
  assert.equal(merge.getAttribute("aria-label"), "合并清单，已选 3 份");
  assert.equal(all.checked, true);
  assert.equal(pick("dav:01").checked, false);
  assert.equal(mode("p1").value, "pause");
  assert.deepEqual(calls, []);
  merge.click();
  await idle();
  assert.deepEqual(calls, [["merge", "local:inbox", "inbox", "p1"], "refresh"]);
  assert.equal(count.textContent, "");
  assert.equal(merge.disabled, true);
  assert.equal(merge.classList.contains("mod-cta"), false);
});

test("滴答断开时保留原选项，不能启用同步，其他服务不可编辑", async t => {
  setLanguage("en");
  const { root, calls, mode, change } = fixture(t, false);
  assert.match(root.textContent!, /Disconnected/);
  assert.equal(mode("inbox").value, "sync");
  assert.equal(mode("inbox").disabled, false);
  assert.equal(mode("p1").disabled, true);
  assert.equal(mode("dav:01").disabled, true);
  assert.match(mode("dav:01").closest("tr")!.textContent!, /Service off.*Stays paused/);
  assert.equal(mode("inbox").querySelector<HTMLOptionElement>('[value="localize"]')!.disabled, true);
  change("inbox", "localize");
  assert.equal(mode("inbox").value, "sync");
  change("p1", "sync");
  assert.deepEqual(calls, []);
  change("inbox", "pause");
  await idle();
  change("dav:01", "sync");
  await idle();
  assert.deepEqual(calls, [["mode", "inbox", false], "refresh"]);
});

test("本地使用保留云端清单原模式，禁止重新导入或删除云端，仍可合并本地清单", async t => {
  const { root, calls, pick, mode, change, all, merge } = fixture(t, false, {}, "local");
  assert.equal(root.querySelector(".kc-mode-guide"), null);
  assert.doesNotMatch(root.textContent!, /已断开|自动同步|需点「立即同步」/);
  for (const id of ["inbox", "p1", "dav:01", "dav:02"]) {
    const linked = id === "inbox" || id === "dav:02";
    assert.equal(mode(id).value, linked ? "sync" : "pause");
    assert.equal(mode(id).disabled, true);
    assert.equal(pick(id).disabled, true);
    assert.match(mode(id).closest("tr")!.textContent!, linked ? /服务未启用.*恢复同步/ : /服务未启用.*仍暂停/);
    change(id, linked ? "pause" : "sync");
  }
  const restore = root.querySelector<HTMLButtonElement>(".kc-list-restore")!;
  assert.equal(restore.disabled, true);
  restore.click();
  change("inbox", "localize");
  assert.deepEqual(calls, []);
  all.click();
  merge.click();
  await idle();
  assert.deepEqual(calls, [["merge", "local:inbox", "local:tasks"], "refresh"]);
  assert.equal(mode("inbox").disabled, true);
});

test("启用 WebDAV 时只允许修改 WebDAV，其他服务有缓存连接也不可用", async t => {
  const { root, calls, mode, change } = fixture(t, true, {}, "webdav");
  assert.equal(root.querySelector(".kc-mode-delete"), null);
  assert.equal(root.querySelector<HTMLButtonElement>(".kc-list-restore")!.disabled, true);
  assert.equal(mode("local:inbox").disabled, true);
  assert.equal(mode("inbox").disabled, true);
  assert.equal(mode("dav:02").disabled, true);
  assert.equal(mode("dav:01").disabled, false);
  change("inbox", "localize");
  change("dav:02", "pause");
  change("local:inbox", "sync");
  change("dav:01", "sync");
  await idle();
  assert.deepEqual(calls, [["mode", "dav:01", true], "refresh"]);
  assert.equal(mode("inbox").disabled, true);
});

test("取消时保留合并勾选，失败时还原下拉并就近提示，执行时禁止重复请求", async t => {
  let operations = 0;
  const { root, calls, pick, mode, change, merge, all } = fixture(t, true, {
    merge: async () => { operations++; throw new ApprovalCancelled("cancelled"); },
    mode: async () => { operations++; throw new Error("目标已变化"); },
  });
  pick("local:inbox").click();
  merge.click();
  assert.ok(mode("p1").disabled && merge.disabled && all.disabled);
  merge.click();
  await idle();
  assert.ok(pick("local:inbox").checked);
  assert.equal(merge.disabled, false);
  assert.equal(merge.querySelector(".kc-list-count")!.textContent, "1");
  assert.doesNotMatch(root.textContent!, /cancelled/);
  change("p1", "sync");
  await idle();
  assert.equal(mode("p1").value, "pause");
  assert.equal(mode("p1").disabled, false);
  assert.match(mode("p1").closest("tr")!.textContent!, /目标已变化/);
  assert.deepEqual(calls, []);
  assert.equal(operations, 2);
});

test("仅滴答可选择删除云端任务，选择后由确认流程接手，取消不改变模式", async t => {
  const { root, calls, mode, change } = fixture(t, true, {
    binding: async (id, restore) => {
      calls.push([id, restore]);
      throw new ApprovalCancelled("cancelled");
    },
  });
  const labels = (id: string) => [...mode(id).options].map(item => item.textContent);
  assert.deepEqual(labels("inbox"), ["同步", "暂停同步", "仅本地（云端删除）"]);
  assert.deepEqual(labels("dav:01"), ["同步", "暂停同步"]);
  assert.deepEqual(labels("local:inbox"), ["同步", "仅本地"]);
  change("inbox", "localize");
  await idle();
  assert.equal(mode("inbox").value, "sync");
  change("p1", "localize");
  await idle();
  assert.equal(mode("p1").value, "pause");
  change("dav:01", "localize");
  change("local:inbox", "localize");
  root.querySelector<HTMLButtonElement>(".kc-list-restore")!.click();
  await idle();
  assert.deepEqual(calls, [["inbox", false], ["p1", false], ["p2", true]]);
});
