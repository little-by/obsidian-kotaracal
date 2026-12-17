import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { DavClient, collectionUrl, type DavKind, type DavRequest } from "../src/dav-client";
import { prepareDavDeletion, syncDav } from "../src/dav-sync";
import { readWeb } from "../src/dav-web";
import { setLanguage } from "../src/i18n";
import { draft } from "../src/merge";
import { newTaskIn, type DavList } from "../src/routing";
import { resolve, type Entry } from "../src/sync";

const { window } = new JSDOM();
Object.assign(globalThis, { DOMParser: window.DOMParser });
test.after(() => window.close());

const base = "https://dav.example.org/dav/tasks/";
const uid = "12345678-1234-4789-8abc-000000000001";
const file = "kotaracal-" + uid + ".json";
const xml = (items: string) => '<d:multistatus xmlns:d="DAV:">' + items + "</d:multistatus>";
const row = (href: string, etag = "&quot;abc&quot;", type = "") =>
  "<d:response><d:href>" + href + "</d:href><d:propstat><d:prop><d:getetag>" + etag +
  "</d:getetag>" + type + "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>";
const folder = "<d:resourcetype><d:collection/></d:resourcetype>";
const response = (status: number, text = "", headers: Record<string, string> = {}) => ({ status, text, headers });
function mock(kind: DavKind, ...replies: ReturnType<typeof response>[]) {
  const calls: Parameters<DavRequest>[0][] = [];
  const client = new DavClient(kind, base, "示例", "test:pass", async options => {
    calls.push(options);
    return replies.shift()!;
  });
  return { client, calls };
}

test("DAV accepts HTTPS collection paths and local development only, without URL credentials or queries", () => {
  assert.equal(collectionUrl(" https://DAV.Example.Org:443/dav/tasks "), base);
  assert.equal(collectionUrl("http://[::1]:8080/"), "http://[::1]:8080/");
  assert.equal(collectionUrl("http://127.0.0.1:8080/cal"), "http://127.0.0.1:8080/cal/");
  assert.equal(collectionUrl("http://localhost/任务"), "http://localhost/%E4%BB%BB%E5%8A%A1/");
  for (const invalid of ["http://dav.example.org", "http://localhost.example.org/", "https://user:pass@example.org",
    "http://@localhost/", "file:///tmp/a", "ftp://localhost", "//example.org", "/a/", "https:/example.org/",
    base + "?token=password", base + "#", base + "sub/..", base + "%2E.", base + "path%2Fto", base + "%00",
    base + "sub\\dir", base + "sub//dir", base + "%ZZ", base + "%252E%252E", base + "x\ny"]) {
    assert.throws(() => collectionUrl(invalid));
  }
});

test("DAV rejects C0 and DEL in credentials and raw or encoded URL segments", () => {
  for (const code of [...Array.from({ length: 32 }, (_, i) => i), 127]) {
    const char = String.fromCharCode(code);
    assert.throws(() => collectionUrl(base + "a" + char + "b"));
    assert.throws(() => collectionUrl(base + "a" + encodeURIComponent(char) + "b"));
    assert.throws(() => new DavClient("webdav", base, "user", "test" + char, async () => response(200)));
  }
});

test("WebDAV validates nested task fields and keeps local-only metadata out of the task", () => {
  const task = { ...draft("source", ""), title: "Test", tags: ["one"], items: [{ id: "a", title: "Item", status: 1 }] };
  const record = { schema: "kotaracal.task.v1", uid, task };
  const read = (value: unknown) => readWeb(JSON.stringify(value), file);
  assert.deepEqual(read(record).task.items, task.items);
  assert.equal("projectId" in read(record).task, false);
  for (const patch of [{ tags: [false] }, { status: "0" }, { priority: "1" }, { items: [null] },
    { items: [{ ...task.items[0], status: true }] }]) {
    assert.throws(() => read({ ...record, task: { ...task, ...patch } }));
  }
});

test("CalDAV uses a VTODO-only Depth 1 REPORT, resolving DAV paths, absolute and relative URLs", async () => {
  const listing = xml(row("/dav/%74asks/one.ics") + row("two%20words.ics") + row(base + "三.ics"));
  const { client, calls } = mock("caldav", response(207, listing), response(207, '<multistatus xmlns="DAV:"/>'));
  assert.deepEqual(await client.list(), ["one.ics", "two%20words.ics", "%E4%B8%89.ics"].map(name =>
    ({ href: base + name, etag: '"abc"' })));
  assert.deepEqual(await client.list(), []);
  const sent = calls[0];
  assert.equal(sent.url, base);
  assert.equal(sent.method, "REPORT");
  assert.equal(sent.headers.Depth, "1");
  assert.equal(sent.headers.Authorization, "Basic " + Buffer.from("示例:test:pass").toString("base64"));
  assert.equal(sent.throw, false);
  assert.match(sent.body!, /name="VTODO"/);
  assert.doesNotMatch(sent.body!, /VEVENT|calendar-data|test:pass/);
});

test("WebDAV ignores the directory, subcollections and unrelated files, even on a default XML namespace", async () => {
  const items = row("/dav/tasks", "", folder) + row("sub/", "", folder) + row("readme.md", "") +
    row("kotaracal-backup.json", "") + row("other.ics") + row(file);
  const listing = xml(items).replaceAll("d:", "").replace('xmlns:d="DAV:"', 'xmlns="DAV:"');
  const { client, calls } = mock("webdav", response(207, listing));
  assert.deepEqual(await client.list(), [{ href: base + file, etag: '"abc"' }]);
  assert.equal(calls[0].method, "PROPFIND");
  assert.equal(calls[0].headers.Depth, "1");
  assert.match(calls[0].body!, /resourcetype/);
  for (const href of ["readme.md", "other.ics", file + ".bak", "kotaracal-private.json", file + "/"]) {
    await assert.rejects(client.get(href));
    await assert.rejects(client.put(href, "{}"));
    await assert.rejects(client.remove(href, '"abc"'));
  }
  assert.equal(calls.length, 1);
});

test("Every DAV method rejects nested, cross-origin and ambiguous paths before sending credentials", async () => {
  const invalid = ["https://other.example.org/dav/tasks/a.ics", "https://user@dav.example.org/dav/tasks/a.ics",
    "https://dav.example.org:8080/dav/tasks/a.ics", "//dav.example.org/dav/tasks/a.ics", "/dav/tasks2/a.ics",
    "https://dav.example.org/dav/other/a.ics", "../tasks/a.ics", "/dav/tasks/a/b.ics", "a.ics?x=y", "a.ics#x",
    "%2e%2e/a.ics", "abc%2Fxyz.ics", "x%5Cy.ics", "x%252Fy.ics", "%252e%252e", "a%0D%0A.ics"];
  const { client, calls } = mock("caldav", ...invalid.map(href => response(207, xml(row(href)))));
  for (const href of invalid) {
    await assert.rejects(client.list());
  }
  for (const href of [...invalid, base]) {
    await assert.rejects(client.get(href));
    await assert.rejects(client.put(href, "test"));
    await assert.rejects(client.remove(href, '"abc"'));
  }
  assert.equal(calls.length, invalid.length);
  assert.ok(calls.every(call => call.url === base && call.method === "REPORT"));
});

test("Malformed, ambiguous and truncated DAV listings cannot look like an empty or partial sync", async () => {
  const good = row("one.ics");
  for (const listing of ["", "<html/>", "<multistatus/>", "<d:multistatus>", xml(good + good),
    xml(good + row("%6Fne.ics")), xml("<d:response/>"), xml(good + "<response/>"), xml(good + "<d:error/>"),
    xml(good + "<d:status>HTTP/1.1 507 Error</d:status>"), xml(good + "<d:next/>"),
    xml(good.replace("200 OK", "403 Forbidden")), xml(good.replace("200 OK", "404 Not Found")),
    xml(good + "<d:response><d:href>" + base + "</d:href><d:status>HTTP/1.1 507 Error</d:status></d:response>"),
    '<!DOCTYPE d:multistatus [<!ENTITY text "fake">]>' + xml(good)]) {
    await assert.rejects(mock("caldav", response(207, listing)).client.list());
  }
  await assert.rejects(mock("webdav", response(207, xml(""))).client.list());
  await assert.rejects(mock("caldav", response(200, xml(good))).client.list());
});

test("Strong validators are mandatory for DAV reads, updates and deletes", async () => {
  for (const invalid of ["", "abc", "*", 'W/"weak"', '"a", "b"', '"abc"\r\nX: y']) {
    const { client, calls } = mock("caldav", response(200, "test", { etag: invalid }), response(207, xml(row("a", invalid))));
    await assert.rejects(client.get("a"), /ETag/);
    await assert.rejects(client.list(), /ETag/);
    await assert.rejects(client.put("a", "test", invalid), /ETag/);
    await assert.rejects(client.remove("a", invalid), /ETag/);
    assert.equal(calls.length, 2);
  }
  await assert.rejects(mock("caldav", response(200)).client.get("a"), /ETag/);
  await assert.rejects(mock("caldav", response(200, "", { ETag: '"a"', etag: '"b"' })).client.get("a"), /ETag/);
});

test("WsgiDAV bare getetag is quoted only in PROPFIND, never trusted for GET or write preconditions", async () => {
  const raw = "9c2f882a4ad67551c91ab4e73203167f-1797097264-362";
  const quoted = '"' + raw + '"';
  const { client, calls } = mock("webdav", response(207, xml(row(file, raw))),
    response(200, "value", { etag: quoted }), response(200, "value", { etag: raw }), response(204));
  const [item] = await client.list();
  assert.equal(item.etag, quoted);
  assert.equal((await client.get(item.href))?.etag, item.etag);
  await assert.rejects(client.get(item.href), /ETag/);
  await assert.rejects(client.put(item.href, "edit", raw), /ETag/);
  await assert.rejects(client.remove(item.href, raw), /ETag/);
  await client.put(item.href, "edit", item.etag);
  assert.equal(calls.at(-1)?.headers["If-Match"], quoted);
  for (const unsafe of ["*", 'W/"unsafe"', "W/unsafe", "one,two", "one two", ""]) {
    await assert.rejects(mock("webdav", response(207, xml(row(file, unsafe)))).client.list(), /ETag/);
  }
});

test("DAV uses create-only and version-specific writes and reads ETag headers case-insensitively", async () => {
  for (const kind of ["caldav", "webdav"] as const) {
    const { client, calls } = mock(kind, response(404), response(201), response(200, "one", { eTaG: '"v1"' }),
      response(204), response(200, "two", { etag: '"v2"' }), response(204));
    const url = base + (kind === "caldav" ? "task.ics" : file);
    assert.equal(await client.get(url), null);
    await client.put(url, "one");
    const current = await client.get(url);
    assert.deepEqual(current, { text: "one", etag: '"v1"' });
    await client.put(url, "two", current.etag);
    await client.remove(url, (await client.get(url))!.etag);
    assert.deepEqual(calls.map(call => call.method), ["GET", "PUT", "GET", "PUT", "GET", "DELETE"]);
    assert.equal(calls[1].headers["If-None-Match"], "*");
    assert.equal(calls[1].headers["If-Match"], undefined);
    assert.equal(calls[3].headers["If-Match"], '"v1"');
    assert.equal(calls[3].headers["If-None-Match"], undefined);
    assert.equal(calls[5].headers["If-Match"], '"v2"');
    assert.match(calls[3].headers["Content-Type"], kind === "caldav" ? /text\/calendar/ : /application\/json/);
    assert.ok(calls.every(call => call.url === url));
  }
});

test("DAV errors hide private details and never retry a refused or unconfirmed write", async context => {
  setLanguage("en");
  context.after(() => setLanguage("zh"));
  const failed = new DavClient("caldav", base, "user", "private", async req => {
    throw new Error(req.url + req.headers.Authorization + "private");
  });
  await assert.rejects(failed.list(), { message: "Could not reach the DAV server. Check the network and URL." });
  assert.throws(() => new DavClient("caldav", base, "user:name", "private", async () => response(200)));
  for (const status of [202, 207, 302, 401, 403, 409, 412, 500]) {
    const { client, calls } = mock("caldav", response(status, "private"), response(status, "private"));
    await assert.rejects(client.put("a.ics", "private", '"abc"'), new RegExp("HTTP " + status));
    await assert.rejects(client.remove("a.ics", '"abc"'), error =>
      error instanceof Error && !/private|dav.example.org/.test(error.message));
    assert.equal(calls.length, 2);
  }
});

test("DAV bounds per-task data by encoded size before a write or returning downloaded data", async () => {
  const text = "日".repeat(1_400_000);
  const { client, calls } = mock("webdav", response(200, text, { etag: '"abc"' }));
  await assert.rejects(client.put(file, text));
  await assert.rejects(client.get(file));
  assert.equal(calls.length, 1);
});

// The two clients share only these remote files, not their local IDs, entries
// or sync checkpoints. Require real DAV preconditions even in this fixture.
function webFolder(fixedEtag?: string) {
  const files = new Map<string, { etag: string; text: string }>();
  const methods: string[] = [];
  let version = 0, drop = false;
  const request: DavRequest = async ({ method, url, headers, body }) => {
    methods.push(method);
    if (method === "PROPFIND" && url === base) {
      return response(207, xml(row(base, "", folder) + row("other.json") +
        [...files].map(([href, item]) => row(href, fixedEtag ? item.etag.slice(1, -1) : item.etag)).join("")));
    }
    const item = files.get(url);
    if (method === "GET") return item ? response(200, item.text, { etag: item.etag }) : response(404);
    if (item ? headers["If-Match"] !== item.etag : headers["If-None-Match"] !== "*") return response(412);
    if (method === "DELETE" && item) {
      files.delete(url);
      return response(204);
    }
    if (method === "PUT" && body) {
      files.set(url, { etag: fixedEtag ?? '"' + ++version + '"', text: body });
      if (drop) { drop = false; throw new Error("Lost response"); }
      return response(item ? 204 : 201);
    }
    return response(405);
  };
  function device(name: string) {
    const list: DavList = { id: "dav:" + name, kind: "webdav", enabled: true, host: "dav.example.org", identity: "demo", name };
    const connection = { url: base, client: new DavClient(list.kind, base, "user", "test", request) };
    const entries: Entry[] = [];
    function create(title: string, parent?: Entry) {
      const task = newTaskIn({ ...draft(list.id, "2026-10-02"), title, parentId: parent?.task.id }, list.id);
      const entry: Entry = { task };
      entries.push(entry);
      return entry;
    }
    return { create, entries, sync: () => syncDav(list, connection, entries, async () => {}),
      prepare: (members: Entry[]) => prepareDavDeletion(list, connection, members) };
  }
  return { files, methods, device, dropNextWriteResponse: () => { drop = true; } };
}

test("WebDAV transfers a hierarchy between devices, reconciles edits and guards deletion with a fresh ETag", async () => {
  const { device, methods, files } = webFolder();
  const a = device("desktop"), b = device("tablet");
  const parent = a.create("课程资料"), child = a.create("校对清单", parent);
  parent.path = "notes/private.md";
  await a.sync();
  assert.equal(files.size, 2);
  for (const { text } of files.values()) assert.doesNotMatch(text, /private\.md|dav:desktop|dav:tablet/);
  await b.sync();
  const [otherParent, otherChild] = b.entries;
  assert.notEqual(otherParent.task.id, parent.task.id);
  assert.equal(otherChild.task.parentId, otherParent.task.id);
  assert.equal(otherChild.task.title, child.task.title);
  assert.equal(otherParent.path, undefined);
  const start = methods.length;
  await b.sync();
  assert.deepEqual(methods.slice(start), ["PROPFIND"]);

  parent.task = { ...parent.task, title: "更新资料" };
  otherParent.task = { ...otherParent.task, content: "确认目录\n附表" };
  otherChild.task = { ...otherChild.task, status: 2 };
  await a.sync();
  await b.sync();
  await a.sync();
  assert.equal(otherParent.task.title, "更新资料");
  assert.equal(parent.task.content, "确认目录\n附表");
  assert.equal(child.task.status, 2);

  parent.task = { ...parent.task, title: "甲" };
  otherParent.task = { ...otherParent.task, title: "乙" };
  await a.sync();
  const before = methods.length;
  await b.sync();
  assert.deepEqual(otherParent.problem?.fields, ["title"]);
  assert.equal(otherParent.problem?.remote?.title, "甲");
  assert.equal(otherParent.task.title, "乙");
  assert.ok(!methods.slice(before).includes("PUT"));
  resolve(otherParent, "theirs");
  await b.sync();
  assert.equal(otherParent.task.title, "甲");
  await assert.rejects(a.prepare([parent]));
  const stale = await a.prepare([child, parent]);
  otherChild.task = { ...otherChild.task, status: 0 };
  await b.sync();
  await assert.rejects(stale(child), /412/);
  assert.equal(files.size, 2);
  await a.sync();
  assert.equal(child.task.status, 0);
  const remove = await a.prepare([child, parent]);
  await remove(child);
  await remove(parent);
  await b.sync();
  assert.equal(files.size, 0);
  assert.equal(b.entries.length, 2);
  assert.ok(b.entries.every(entry => entry.problem?.missing));
});

test("WsgiDAV same-second completion edits survive stale deletes and refresh on both Windows and inode ETags", async () => {
  for (const tag of ['"9c2f882a4ad67551c91ab4e73203167f-1797097264-362"', '"4194838-1797097264-362"']) {
    const { device, methods, files } = webFolder(tag);
    const a = device("desktop"), b = device("tablet");
    const entry = a.create("确认日程");
    await a.sync();
    await b.sync();
    const stale = await a.prepare([entry]);
    const [other] = b.entries;
    other.task = { ...other.task, status: 2 };
    await b.sync();
    assert.equal(entry.dav?.etag, tag);
    assert.equal(other.dav?.etag, tag);
    await assert.rejects(stale(entry));
    assert.equal(files.size, 1);
    assert.ok(!methods.includes("DELETE"));
    await a.sync();
    assert.equal(entry.task.status, 2);
    const remove = await a.prepare([entry]);
    await remove(entry);
    assert.equal(files.size, 0);
  }
});

test("WebDAV recovers a lost create response without duplicates and refuses to publish across a broken inventory", async () => {
  const { device, methods, files, dropNextWriteResponse } = webFolder();
  const a = device("a");
  const entry = a.create("离线编辑");
  dropNextWriteResponse();
  await assert.rejects(a.sync());
  assert.equal(files.size, 1);
  await a.sync();
  assert.ok(entry.base && entry.dav && !entry.problem);
  assert.equal(methods.filter(method => method === "PUT").length, 1);
  const [href] = files.keys();
  files.set(href, { etag: '"bad"', text: '{"schema":"other"}' });
  const b = device("b");
  b.create("尚未上传");
  await assert.rejects(b.sync());
  assert.equal(methods.filter(method => method === "PUT").length, 1);
  assert.equal(files.size, 1);
  assert.equal(b.entries[0].base, undefined);
});
