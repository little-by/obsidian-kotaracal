import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { DidaApi } from "../src/api";
import { setLanguage } from "../src/i18n";
import { draft, labels } from "../src/merge";
import { NATIVE_PROJECT } from "../src/native-tasks";
import { newNote, readNote } from "../src/notes-format";
import { fileActions, isArchiveFolder } from "../src/removal";
import { emptyState, SyncEngine } from "../src/sync";

afterEach(() => setLanguage("zh"));

test("Language changes localize generated labels while preserving user lists, task IDs and note text", async () => {
  const api = new DidaApi("mock", async () => ({
    status: 200,
    text: JSON.stringify([{ id: "inbox92", name: "收集箱" }, { id: "p", name: "收集箱" }]),
  }));
  const task = { ...draft("inbox", "2026-12-12"), title: "项目", content: "正文", tags: ["中文"] };
  const source = newNote(task, "body");
  const state = emptyState();
  setLanguage("en");
  assert.equal(state.folder, "滴答任务");
  assert.equal(emptyState().folder, "Dida Tasks");
  assert.deepEqual((await api.projects()).map(p => [p.id, p.name]), [["inbox", "Inbox"], ["p", "收集箱"]]);
  assert.equal(labels.content, "Description");
  assert.equal(NATIVE_PROJECT.name, "Obsidian tasks");
  assert.match(fileActions.archive, /Archived/);
  assert.ok(isArchiveFolder("已归档"));
  assert.deepEqual(readNote(source, task), task);
  assert.equal(newNote(task, "body"), source);
  assert.throws(() => readNote(source.replace("kotaracal-priority: 0", "kotaracal-priority: 4"), task), /0, 1, 3, 5/);
  setLanguage("zh");
  assert.equal((await api.projects())[0].name, "收集箱");
  assert.equal(labels.content, "描述");
  assert.equal(NATIVE_PROJECT.name, "Obsidian 任务");
  assert.match(fileActions.archive, /已归档/);
  assert.ok(isArchiveFolder("Archived"));
});

test("API errors use the active language and omit service response details", async () => {
  const api = new DidaApi("mock", async () => ({ status: 401, text: "secret response" }));
  setLanguage("en");
  await assert.rejects(api.projects(), { message: "Dida365 (HTTP 401). The API token is invalid or has expired." });
  setLanguage("zh");
  await assert.rejects(api.projects(), { message: "滴答清单 HTTP 401，API 口令无效或已过期" });
});

test("Conflicts keep stable field IDs and use localized labels on each sync", async () => {
  const base = { ...draft("inbox", ""), id: "t1", title: "Base", content: "Initial" };
  const remote = { ...base, title: "Remote", content: "Cloud" };
  const state = emptyState();
  state.entries.push({ base, task: { ...base, title: "Local", content: "Note" } });
  const writes: string[] = [];
  const api = new DidaApi("mock", async ({ method, url }) => {
    // Dida365 queries completion history via POST.
    if (method !== "GET" && !url.endsWith("/task/completed")) writes.push(method);
    const result = url.endsWith("/data") ? { tasks: [remote] } : url.endsWith("/t1") ? remote : [];
    return { status: 200, text: JSON.stringify(result) };
  });
  const engine = new SyncEngine(state, api, async () => {});
  setLanguage("en");
  await engine.sync();
  assert.match(state.entries[0].problem?.message ?? "", /Title, Description/);
  assert.deepEqual(state.entries[0].problem?.fields, ["title", "content"]);
  setLanguage("zh");
  await engine.sync();
  assert.match(state.entries[0].problem?.message ?? "", /标题、描述/);
  assert.deepEqual(state.entries[0].problem?.fields, ["title", "content"]);
  assert.deepEqual(writes, []);
});
