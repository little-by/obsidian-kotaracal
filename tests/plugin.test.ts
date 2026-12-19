import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { linkedId } from "../src/notes-format";
import type { Transport } from "../src/api";
import type { State } from "../src/sync";
import { emptyState } from "../src/sync";
import type { DavRequest } from "../src/dav-client";
import { DavAccounts } from "../src/dav-account";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";

// Load the CommonJS entry point exactly as a plugin would be loaded. The only
// external module is the in-memory Obsidian host. All traffic stays in process.
test("插件完整流程：保留本地任务 → 连接滴答 → 双击笔记 → 上传和回填 ID → 两端编辑 → 完成 → 重载", async t => {
  const { window } = new JSDOM("<body><main></main></body>", { url: "https://example.invalid" });
  t.after(() => window.close());
  const doc = window.document;
  Object.assign(window.HTMLElement.prototype, {
    createEl(this: HTMLElement, tag: string, options: Record<string, string> = {}) {
      const element = doc.createElement(tag);
      for (const [key, value] of Object.entries(options)) {
        if (key === "text") element.textContent = value;
        else if (key === "cls") element.className = value;
        else element.setAttribute(key, value);
      }
      this.append(element);
      return element;
    },
    createDiv(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("div", typeof opts === "string" ? { cls: opts } : opts); },
    createSpan(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("span", typeof opts === "string" ? { cls: opts } : opts); },
    empty(this: HTMLElement) { this.replaceChildren(); },
    addClass(this: HTMLElement, name: string) { this.classList.add(name); },
    appendText(this: HTMLElement, text: string) { this.append(text); },
    setText(this: HTMLElement, text: string) { this.textContent = text; },
  });
  const click = (selector: string) => {
    const el = doc.querySelector<HTMLElement>(selector);
    assert.ok(el, "缺少控件 " + selector);
    el.click();
  };
  const clickButton = (text: string) => {
    const el = [...doc.querySelectorAll("section button")].reverse().find(btn => btn.textContent === text);
    assert.ok(el, "缺少按钮 " + text);
    (el as HTMLButtonElement).click();
  };
  const doubleClickTask = () => {
    const el = doc.querySelector<HTMLElement>(".dc-open")!;
    el.click();
    el.click();
    el.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  };
  const read = (selector: string) => doc.querySelector<HTMLInputElement>(selector)!;
  class TFile {
    extension = "md";
    constructor(public path: string, public body: string) {}
  }
  const files: TFile[] = [], opened: TFile[] = [];
  const processed: TFile[] = [], jumps: { file: TFile; line: number }[] = [];
  const commands = new Map<string, () => void>();
  const commandNames = new Map<string, string>();
  const defaultHotkeys = new Map<string, import("obsidian").Hotkey[]>();
  let calendarActivations = 0;
  let onFileOpen: (file: TFile) => void;
  const notices: string[] = [];
  const secrets = new Map<string, string>();
  const reads: string[] = [];
  const backups = new Map<string, string>();
  let blockBackup = false;
  let saved: State | undefined;
  let storageFails = false;
  const app = {
    secretStorage: {
      getSecret: (k: string) => { reads.push(k); return secrets.get(k); },
      setSecret: (k: string, v: string) => secrets.set(k, v),
    },
    metadataCache: {
      on() {},
      getFileCache: (file: TFile) => ({ frontmatter: { "k-id": linkedId(file.body) } }),
    },
    vault: {
      configDir: ".obsidian",
      adapter: {
        exists: async (path: string) => backups.has(path) || path.endsWith("/backups"),
        mkdir: async () => {},
        list: async () => ({ files: [...backups.keys()], folders: [] }),
        read: async (path: string) => backups.get(path)!,
        write: async (path: string, text: string) => {
          if (blockBackup) throw new Error("Disk full");
          backups.set(path, text);
        },
        remove: async (path: string) => { backups.delete(path); },
      },
      on() {},
      getMarkdownFiles: () => files,
      getFileByPath: (p: string) => files.find(f => f.path === p),
      getResourcePath: (f: TFile) => "app://local/" + f.path,
      getAbstractFileByPath: (p: string) => files.find(f => f.path === p),
      getFolderByPath: () => ({}),
      create: async (p: string, body: string) => { const f = new TFile(p, body); files.push(f); return f; },
      process: async (f: TFile, cb: (value: string) => string) => {
        f.body = cb(f.body);
        processed.push(f);
        return f.body;
      },
      read: async (f: TFile) => f.body,
      cachedRead: async (f: TFile) => f.body,
      trash: async (file: TFile, system: boolean) => {
        assert.equal(system, false);
        assert.ok(files.includes(file));
        files.splice(files.indexOf(file), 1);
      },
    },
    workspace: {
      on(event: string, cb: (file: TFile) => void) { if (event === "file-open") onFileOpen = cb; },
      getLeavesOfType: (type: string) => type === "markdown" ? opened.map(file => ({
        view: { file },
        setEphemeralState: ({ line }: { line: number }) => jumps.push({ file, line }),
      })) : [{ view: pane }],
      getLeaf: () => ({ openFile: async (file: TFile, options?: { eState?: { line: number } }) => {
        opened.push(file);
        if (options?.eState) jumps.push({ file, line: options.eState.line });
      } }),
      onLayoutReady: (cb: () => void) => cb(),
      revealLeaf() {},
      setActiveLeaf(leaf: { view: unknown }, options: { focus?: boolean }) {
        if (leaf.view === pane && options.focus) calendarActivations++;
      },
    },
  };
  class Plugin {
    app = app;
    addSettingTab() {} registerEvent() {} addRibbonIcon() {}
    addCommand(command: import("obsidian").Command) {
      commandNames.set(command.id, command.name);
      if (command.hotkeys?.length) defaultHotkeys.set(command.id, command.hotkeys);
      if (command.callback) commands.set(command.id, command.callback);
    }
    registerView(_name: string, create: (leaf: object) => typeof pane) { pane = create({}); }
    loadData() { return structuredClone(saved); }
    saveData(state: State) {
      if (storageFails) throw new Error("Storage unavailable");
      saved = structuredClone(state);
    }
  }
  class Modal {
    contentEl = doc.createElement("section");
    setTitle() {}
    onOpen() {}
    onClose() {}
    open() {
      this.contentEl.addEventListener("host-close", () => this.close(), { once: true });
      doc.body.append(this.contentEl);
      this.onOpen();
    }
    close() { this.onClose(); this.contentEl.remove(); }
  }
  class ItemView { contentEl = doc.querySelector("main"); }
  const controls = new Map<string, (value: unknown) => void>();
  class Setting {
    name = "";
    inputEl = doc.createElement("input");
    selectEl = doc.createElement("select");
    buttonEl = doc.createElement("button");
    settingEl: HTMLElement;
    constructor(parent: HTMLElement) {
      this.settingEl = parent.createDiv("setting-item");
    }
    setName(name: string) { this.name = name; return this; }
    setHeading() { return this; }
    setDesc() { return this; }
    addText(configure: (control: Setting) => void) { this.settingEl.append(this.inputEl); configure(this); return this; }
    addDropdown(configure: (control: Setting) => void) { this.settingEl.append(this.selectEl); configure(this); return this; }
    addSlider = this.addText;
    addToggle = this.addText;
    addButton(configure: (control: Setting) => void) { this.settingEl.append(this.buttonEl); configure(this); return this; }
    addOptions(options: Record<string, string>) {
      for (const [value, label] of Object.entries(options)) this.addOption(value, label);
      return this;
    }
    addOption(value: string, label: string) { this.selectEl.add(new window.Option(label, value)); return this; }
    setValue(value: unknown) {
      if (this.selectEl.parentElement) this.selectEl.value = String(value);
      else if (typeof value === "boolean") this.inputEl.checked = value;
      else this.inputEl.value = String(value);
      return this;
    }
    setPlaceholder() { return this; }
    setButtonText(label: string) { this.buttonEl.textContent = label; return this; }
    setLimits() { return this; }
    setDynamicTooltip() { return this; }
    onClick(action: () => void) { this.buttonEl.onclick = action; return this; }
    onChange(change: (value: unknown) => void) {
      controls.set(this.name, value => { this.setValue(value); change(value); });
      return this;
    }
  }
  let pane!: { onOpen(): Promise<void>; onClose(): Promise<void> };
  const secret = "fake-token-test-only";
  let remote: Record<string, unknown> | null = null;
  let created = 0;
  let inboxIdentity = "inbox";
  const projects: { id: string; name: string; color: string }[] = [];
  const payloads: string[] = [];
  let davRequest: DavRequest | undefined;
  const requestUrl: Transport = async req => {
    if (davRequest && req.url.startsWith("https://fixture.example.org/")) return davRequest(req);
    assert.equal(req.headers.Authorization, "Bearer " + secret);
    assert.ok(req.url.startsWith("https://api.dida365.com/open/v1/"));
    const path = new URL(req.url).pathname.slice("/open/v1".length);
    payloads.push(req.body ?? "");
    let response: unknown;
    switch (path) {
      case "/project":
        if (req.method === "POST") projects.push({ id: "p1", ...JSON.parse(req.body!) });
        response = req.method === "POST" ? projects.at(-1) : projects;
        break;
      case "/project/p1": response = Object.assign(projects[0], JSON.parse(req.body!)); break;
      case "/project/p1/data": response = { tasks: [] }; break;
      case "/task/completed": response = remote?.status === 2 ? [remote] : []; break;
      case "/project/inbox/data": response = { project: { id: inboxIdentity }, tasks: remote?.status === 0 ? [remote] : [] }; break;
      case "/project/inbox/task/server1":
      case "/project/inbox/task/server2":
        if (req.method === "DELETE") remote = null;
        else response = remote;
        break;
      case "/task":
        assert.equal(remote, null);
        response = remote = { ...JSON.parse(req.body!), id: "server" + ++created, status: 0 };
        break;
      case "/task/server1": response = remote = { ...remote, ...JSON.parse(req.body!) }; break;
      case "/project/inbox/task/server1/complete":
      case "/project/inbox/task/server2/complete": remote!.status = 2; break;
      default: assert.fail("未预期的请求 " + path);
    }
    return { status: 200, text: JSON.stringify(response) ?? "" };
  };
  const js = buildSync({ entryPoints: ["src/main.ts"], bundle: true, minify: true, write: false,
    external: ["obsidian"], platform: "browser", format: "cjs", target: "es2020" }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "require", "window", "DOMParser", js)(mod, (name: string) => {
    assert.equal(name, "obsidian");
    return { Plugin, ItemView, Modal, Setting, TFile, getLanguage: () => "zh", addIcon() {}, removeIcon() {},
      PluginSettingTab: class {}, FuzzySuggestModal: class {},
      Notice: class { constructor(text: string) { notices.push(text); } }, requestUrl, setIcon() {} };
  }, window, window.DOMParser);
  const Constructor = (mod.exports as { default: new () => import("../src/main").default }).default;
  let plugin = new Constructor();
  const idle = async () => {
    // The host signals a new frame after the serial file/network work ends.
    await (plugin as unknown as { queue: Promise<void> }).queue;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(plugin.snapshot().error, "");
    assert.equal(plugin.snapshot().issues, 0, JSON.stringify(notices));
  };
  const sync = async () => { click('[aria-label="立即同步"]'); await idle(); };
  const review = async (kind: "body" | "native", approve = true) => {
    await new Promise(resolve => setImmediate(resolve));
    const selector = '[data-upload="' + kind + '"]';
    assert.equal(read(selector).checked, false);
    const summary = doc.querySelector(".dida-upload-count")?.textContent ?? "";
    if (approve) click(selector);
    clickButton(approve ? "确认并保存" : "取消");
    return summary;
  };
  await plugin.onload();
  await pane.onOpen();
  await idle();
  await t.test("教程可从命令与设置打开，查看示例不会同步或写入笔记", () => {
    const before = JSON.stringify(saved);
    for (const open of [commands.get("guide")!, plugin.preferences().guide]) {
      open();
      assert.ok(doc.querySelector(".kc-guide"));
      clickButton("下一步");
      assert.match(doc.querySelector(".kc-guide-page")!.textContent!, /WebDAV/);
      clickButton("关闭教程");
    }
    assert.equal(JSON.stringify(saved), before);
    assert.equal(payloads.length, 0);
    assert.equal(files.length, 0);
  });
  await t.test("遗留笔记弹窗区分无日期任务，按筛选结果勾选，跳过后可重查，失败项留在原处", async () => {
    const notes = Array.from({ length: 8 }, (_, i) => new TFile(
      (i < 3 ? "项目/" : "其他/") + i + ".md", "---\nk-id: task-" + i + "\n---\n正文"));
    files.push(...notes, new TFile("普通笔记.md", "只是一篇普通笔记"));
    const rows = () => doc.querySelectorAll(".kc-review-row");
    const all = ".kc-review-toolbar input";
    const run = ".kc-leftovers .dida-controls button:last-child";
    const filter = () => {
      const search = read(".kc-review-notes input[type=search]");
      search.value = "项目/";
      search.dispatchEvent(new window.Event("input"));
    };
    commands.get("leftovers")!();
    await idle();
    const text = read(".kc-leftovers").textContent!;
    assert.match(text, /无日期/);
    assert.match(text, /本次跳过.*下次检查/);
    assert.match(text, /已归档.*跳过这个文件夹/);
    assert.match(text, /回收站.*手动恢复/);
    assert.doesNotMatch(text, /保留原文件|普通笔记/);
    assert.equal(rows().length, 8);
    assert.equal(read(run).disabled, true);
    click(".kc-review-row input");
    assert.equal(read(all).indeterminate, true);
    assert.equal(read(run).disabled, true, "必须主动选择处理方式");
    click(all);
    filter();
    assert.equal(doc.querySelectorAll(".kc-review-row input:checked").length, 3);
    click('.kc-review-choices [value="keep"]');
    assert.match(read(run).textContent!, /本次跳过（3 篇）/);
    click(run);
    await idle();
    assert.equal(rows().length, 5);
    assert.equal(files.length, 9);
    assert.equal(backups.size, 0);
    clickButton("关闭");
    plugin.preferences().leftovers();
    await idle();
    assert.equal(rows().length, 8);
    filter();
    click(all);
    click('.kc-review-choices [value="trash"]');
    assert.match(read(run).textContent!, /确认移到回收站（3 篇）/);
    notes[0].body = "文件已改为普通笔记";
    click(run);
    assert.equal(read(run).disabled, true);
    await idle();
    assert.equal(rows().length, 6);
    assert.match(read(".kc-review-row .dida-error").textContent!, /变化/);
    assert.match(read(".kc-leftovers [role=status]").textContent!, /2 篇.*1 篇未处理/);
    assert.deepEqual(files.slice(0, -1), [notes[0], ...notes.slice(3)]);
    assert.equal(backups.size, 1);
    assert.deepEqual(JSON.parse([...backups.values()][0]).files.map((f: TFile) => f.path), ["项目/1.md", "项目/2.md"]);
    assert.equal(plugin.snapshot().tasks.length, 0);
    assert.equal(payloads.length, 0);
    clickButton("关闭");
    files.length = 0;
    backups.clear();
  });
  assert.ok(doc.querySelectorAll(".dc-cell").length >= 28);
  const { configure } = plugin.preferences();
  const connect = () => configure({ folder: "滴答任务", interval: 0, defaultProject: "inbox" }, secret);
  await t.test("设置按用途分组，所有服务共用同步间隔，复选框范围与任务笔记目录分开配置", async () => {
    plugin.actions.settings();
    const groups = [...doc.querySelectorAll<HTMLElement>(".kc-settings-group")];
    assert.deepEqual(groups.map(group => group.getAttribute("aria-label")),
      ["常规", "连接与同步", "任务笔记", "原生复选框任务", "视图与快捷键"]);
    const fields = (group: string) => [...doc.querySelectorAll<HTMLElement>(`[data-kc-group="${group}"] [data-kc-field]`)]
      .map(row => row.dataset.kcField);
    assert.deepEqual(fields("sync"), ["syncMethod", "interval", "token", "historyDays"]);
    assert.ok(fields("general").includes("defaultProject"));
    assert.ok(fields("notes").includes("folder"));
    assert.deepEqual(fields("checkboxes"), ["nativePath", "nativeProject", "nativeEnabled"]);
    assert.ok(fields("views").includes("theme"));
    assert.equal(read('[data-kc-field="syncMethod"]').nextElementSibling, read('[data-kc-field="interval"]'));
    const interval = plugin.preferences().state.interval;
    for (const service of ["webdav", "caldav", "dida"]) {
      controls.get("双向同步方式")!(service);
      assert.equal(read('[data-kc-field="interval"]').closest("[hidden]"), null);
      assert.equal(!!read('[data-kc-field="historyDays"]').closest("[hidden]"), service !== "dida");
    }
    controls.get("自动同步间隔")!("30");
    await idle();
    assert.equal(plugin.preferences().state.interval, 30);
    controls.get("自动同步间隔")!(String(interval));
    clickButton("关闭");
    await idle();
    assert.equal(plugin.preferences().state.interval, interval);
    assert.equal(payloads.length, 0);
  });
  await t.test("逐项保存，缺少复选框清单和路径时在对应行解释，不影响其他设置或自动提交口令", async () => {
    plugin.actions.settings();
    const field = (name: string) => read(`[data-kc-field="${name}"]`);
    const error = (name: string) => field(name).querySelector(".dida-error")?.textContent;
    const change = (name: string, value: unknown) => controls.get(name)!(value);
    assert.doesNotMatch(read(".dida-settings").textContent!, /保存设置/);
    clickButton("验证并连接");
    assert.match(error("token")!, /粘贴个人 API 口令/);
    change("API 口令", secret);
    assert.equal(error("token"), "");
    change("与目标清单双向同步", true);
    assert.match(error("nativeProject")!, /目标清单/);
    assert.match(error("nativePath")!, /Markdown/);
    assert.equal(field("nativeEnabled").querySelector("input")!.checked, false);
    change("自定义背景", "bad.txt");
    assert.match(error("background")!, /SVG/);
    change("任务笔记目录", "/invalid");
    field("folder").querySelector("input")!.dispatchEvent(new window.Event("blur"));
    change("复选框扫描范围", "没有这篇笔记.md");
    field("nativePath").querySelector("input")!.dispatchEvent(new window.Event("blur"));
    change("默认显示层级", "4");
    await idle();
    assert.match(error("folder")!, /文件夹/);
    assert.match(error("nativePath")!, /实际存在/);
    assert.match(error("nativeProject")!, /目标清单/);
    assert.equal(saved?.levels, 4);
    assert.equal(plugin.preferences().state.nativeEnabled, false);
    assert.equal(plugin.preferences().state.folder, "KotaraCal");
    change("任务笔记目录", "KotaraCal");
    change("自定义背景", "");
    change("默认显示层级", "2");
    assert.equal(error("background"), "");
    assert.equal(error("folder"), "");
    clickButton("关闭");
    await idle();
    assert.equal(payloads.length, 0);
    assert.equal(secrets.size, 0);
    assert.equal(JSON.stringify(saved).includes(secret), false);
  });
  await t.test("属性前缀校验、补齐、显示关联字段，关闭时保存，输入过程不生成临时前缀", async () => {
    plugin.actions.settings();
    const prefix = controls.get("笔记属性前缀")!;
    const input = read('[data-kc-field="notePrefix"] input');
    const help = read('[data-kc-field="notePrefix"] .kc-prefix-help');
    assert.match(help.textContent!, /当前库.*Markdown.*新库.*todo-id.*todo-.*k-/);
    const property = read('[data-kc-field="newNoteMode"] option[value=property]');
    assert.equal(input.value, "k-");
    assert.match(property.textContent!, /k-content/);
    prefix("x");
    prefix("a b");
    assert.equal(input.getAttribute("aria-invalid"), "true");
    input.dispatchEvent(new window.Event("blur"));
    await idle();
    assert.equal(saved?.notePrefix, "k-");
    prefix("t");
    prefix("todo");
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter" }));
    await idle();
    assert.equal(input.hasAttribute("aria-invalid"), false);
    assert.equal(input.value, "todo-");
    assert.match(property.textContent!, /todo-content/);
    assert.equal(saved?.notePrefix, "todo-");
    prefix("k-");
    clickButton("关闭");
    await idle();
    assert.equal(plugin.preferences().state.notePrefix, "k-");
    assert.deepEqual(saved?.notePrefixHistory, ["todo-"]);
    assert.equal(payloads.length, 0);
  });
  await t.test("未连接时离线创建，连接后的本地清单不进入滴答上传队列", async () => {
    assert.equal(plugin.preferences().state.defaultProject, "local:inbox");
    assert.equal(plugin.preferences().state.folder, "KotaraCal");
    plugin.actions.create("2026-12-10");
    read(".dida-name").value = "本地私人草稿";
    click('form button[type=submit]');
    await idle();
    assert.equal(plugin.snapshot().pending, 0);
    assert.equal(payloads.length, 0);
    const declined = assert.rejects(connect(), /已保留原设置/);
    await review("body", false);
    await declined;
    assert.equal(secrets.size, 0);
    assert.equal(created, 0);
    storageFails = true;
    const failed = assert.rejects(connect(), /Storage unavailable/);
    await review("body");
    await failed;
    storageFails = false;
    assert.equal(plugin.preferences().connected, false);
    assert.ok([...secrets.values()].every(value => !value));
    const connected = connect();
    await review("body");
    await connected;
    assert.equal(saved?.uploads?.body, true);
    await sync();
    assert.equal(created, 0);
    const local = plugin.snapshot().tasks[0];
    assert.equal(local.projectId, "local:inbox");
    assert.equal(local.title, "本地私人草稿");
    assert.equal(plugin.snapshot().projects.filter(p => p.id === "local:inbox").length, 1);
    assert.ok(!payloads.join("").includes(local.title));
    plugin.actions.remove!(local.id);
    clickButton("删除本地任务");
    await idle();
    assert.equal(plugin.snapshot().tasks.length, 0);
  });
  click('.dc-cell[aria-current="date"]');
  assert.equal(doc.querySelector(".dida-name"), null, "单击月历空白处不打开任务编辑器");
  read('.dc-cell[aria-current="date"]').dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  read(".dida-name").value = "整理手稿";
  read(".dida-field textarea").value = "摘要";
  click('form button[type="submit"]');
  await idle();
  assert.equal(plugin.snapshot().pending, 1);
  assert.equal(files.length, 0);
  click(".dc-open");
  await idle();
  assert.equal(files.length, 0, "单击只显示任务详情");
  assert.equal(doc.querySelector(".dc-content")?.textContent, "摘要");
  doubleClickTask();
  doubleClickTask();
  await idle();
  assert.equal(files.length, 1);
  assert.equal(opened.length, 1);
  const file = files[0];
  assert.ok(linkedId(file.body)?.startsWith("local-"));
  assert.match(file.body, /k-description-mode: "body"/);
  assert.ok(file.body.endsWith("---\n摘要"));
  assert.doesNotMatch(file.body, /k-content:/);
  file.body = file.body.replace("---\n", "---\nprivate-property: 其他字段不得上传\n");
  await sync();
  assert.equal(linkedId(file.body), "server1");
  assert.equal(remote!.content, "摘要");
  assert.equal(plugin.snapshot().pending, 0);
  assert.ok(!JSON.stringify(saved).includes(secret));
  file.path = "归档/会议记录.md";
  file.body = file.body.replace("整理手稿", "整理手稿终版");
  file.body += "\n\n- 补充手稿\n- 核对数据";
  remote!.priority = 5;
  await sync();
  assert.equal(remote!.title, "整理手稿终版");
  assert.equal(remote!.content, "摘要\n\n- 补充手稿\n- 核对数据");
  assert.ok(payloads.every(s => !s.includes("其他字段不得上传")));
  assert.match(file.body, /k-priority: 5/);
  remote!.content = "滴答端修改\n\n新的描述";
  await sync();
  assert.ok(file.body.endsWith("---\n滴答端修改\n\n新的描述"));
  assert.match(file.body, /private-property: .*其他字段不得上传/);
  doubleClickTask();
  await idle();
  assert.equal(files.length, 1);

  // The same note can opt out. Future body edits then stay private, while
  // changes to the remote description update only the k-content property.
  click(".dc-open");
  click('[aria-label="配置笔记正文同步"]');
  await idle();
  clickButton("切换为属性同步");
  await idle();
  assert.match(file.body, /k-content:/);
  file.body += "\n个人笔记不得上传";
  remote!.content = "属性模式描述";
  await sync();
  assert.match(file.body, /k-content: .*属性模式描述/);
  assert.ok(file.body.endsWith("个人笔记不得上传"));
  assert.ok(payloads.every(s => !s.includes("个人笔记不得上传")));
  click('[aria-label="关闭详情"]');
  await idle();
  click('.dc-task input[type="checkbox"]');
  await idle();
  await sync();
  assert.equal(remote!.status, 2);
  assert.match(file.body, /k-status: 2/);
  assert.equal(doc.querySelector(".dc-task"), null);
  await pane.onClose();
  plugin.onunload();
  plugin = new Constructor();
  await plugin.onload();
  await pane.onOpen();
  await idle();
  assert.equal(plugin.snapshot().connected, true);
  click(".dc-done input");
  doubleClickTask();
  await idle();
  assert.equal(files.length, 1);
  assert.equal(opened.length, 1);
  assert.equal(plugin.snapshot().tasks.length, 1);
  // Cancelling the editor, and then cancelling a second confirmation, must
  // never send DELETE. Confirming only removes the task, not the Markdown.
  click(".dc-edit");
  clickButton("取消");
  click(".dc-edit");
  clickButton("删除…");
  clickButton("取消");
  assert.equal(remote!.status, 2);
  clickButton("删除…");
  const policy = read("section:last-child .dida-field select");
  assert.equal(policy.value, "");
  clickButton("从滴答删除");
  await idle();
  assert.equal(remote!.status, 2, "每次询问时，未选择文件策略不得删除");
  policy.value = "keep";
  blockBackup = true;
  clickButton("从滴答删除");
  await idle();
  assert.match(read("section:last-child .dida-error").textContent!, /备份/);
  assert.equal(remote!.status, 2, "无法备份时不能删除云端任务");
  blockBackup = false;
  clickButton("取消");
  clickButton("删除…");
  read("section:last-child .dida-field select").value = "keep";
  clickButton("从滴答删除");
  await idle();
  assert.equal(remote, null);
  assert.ok([...backups.keys()].some(path => path.includes("-delete-")));
  assert.ok([...backups.values()].every(text => !text.includes(secret)));
  assert.equal(plugin.snapshot().tasks.length, 0);
  assert.ok(file.body.endsWith("个人笔记不得上传"));
  assert.equal(files.length, 1);

  await t.test("仅打开日历默认注册 Alt+K，执行时聚焦已有日历并保留当前视图", async () => {
    assert.deepEqual([...defaultHotkeys], [["open", [{ modifiers: ["Alt"], key: "K" }]]]);
    const before = calendarActivations;
    const mode = read(".dc-board").dataset.mode;
    commands.get("open")!();
    await idle();
    assert.equal(calendarActivations, before + 1);
    assert.equal(read(".dc-board").dataset.mode, mode);
  });
  await t.test("快捷键命令聚焦指定视图，连续滚动偏好跨视图和插件重载保留", async () => {
    const activate = async (mode: string) => {
      const command = commands.get("open-" + mode);
      assert.ok(command, "未注册打开视图命令 " + mode);
      const before = calendarActivations;
      command();
      await idle();
      assert.equal(calendarActivations, before + 1);
      assert.equal(doc.querySelector<HTMLElement>(".dc-board")!.dataset.mode, mode);
    };
    await activate("week");
    const toggle = '[aria-label="连续滚动"]';
    assert.equal(read(toggle).getAttribute("aria-pressed"), "false");
    click(toggle);
    await idle();
    assert.equal(saved?.continuous, true);
    assert.ok(doc.querySelector(".dc-stream"));
    await activate("today");
    assert.equal(doc.querySelector(toggle), null);
    await activate("lists");
    await activate("month");
    assert.equal(read(toggle).getAttribute("aria-pressed"), "true");
    assert.ok(doc.querySelector(".dc-stream"));
    await pane.onClose();
    plugin.onunload();
    commands.clear();
    plugin = new Constructor();
    await plugin.onload();
    await pane.onOpen();
    await idle();
    assert.equal(plugin.snapshot().continuous, true);
    assert.ok(doc.querySelector(".dc-stream"));
    await activate("week");
    click(toggle);
    await idle();
    assert.equal(saved?.continuous, false);
    assert.equal(doc.querySelector(".dc-stream"), null);
    await activate("month");
  });

  await t.test("设置即时预览主题和 SVG，自动保存相对路径，关闭时刷新未提交的修改", async () => {
    const picture = new TFile("背景/星空.svg", "");
    picture.extension = "svg";
    files.push(picture);
    plugin.actions.settings();
    assert.equal(plugin.preferences().state.historyDays, 90);
    controls.get("已完成任务回溯范围")!("180");
    controls.get("日历主题")!("midnight");
    controls.get("自定义背景")!(picture.path);
    controls.get("背景可见度")!(45);
    const sample = read(".dc-sample");
    assert.equal(sample.dataset.dcTheme, "midnight");
    assert.equal(sample.dataset.dcWallpaper, "true");
    assert.equal(sample.style.getPropertyValue("--dc-visibility"), "45%");
    assert.notEqual(read("main .dida-cal").dataset.dcTheme, "midnight");
    await idle();
    assert.equal(saved?.historyDays, 180);
    assert.equal(saved?.theme, "midnight");
    assert.equal(sample.isConnected, true);
    clickButton("关闭");
    await idle();
    assert.equal(saved?.background, picture.path);
    assert.equal(saved?.backgroundOpacity, 45);
    assert.doesNotMatch(JSON.stringify(saved), /app:\/\/local/);
    assert.equal(read("main .dida-cal").dataset.dcTheme, "midnight");
    assert.equal(read("main .dida-cal").dataset.dcWallpaper, "true");
    assert.equal(doc.querySelector(".dc-sample"), null);
  });

  await t.test("原生任务统计只读，开启只绑定目标文件，定位原行、完成回写、停用重启不重复", async () => {
    const today = read('.dc-cell[aria-current="date"]').dataset.day!;
    const body = ["私人段落不得上传", "", "- [ ] 周会准备 📅 " + today + " ^meeting", "```", "- [ ] 代码示例", "```"].join("\r\n");
    const target = new TFile("日记/今日.md", body);
    const other = new TFile("日记/明日.md", "- [ ] 范围之外");
    files.push(target, other);
    const prefs = plugin.preferences();
    const settings = {
      folder: "滴答任务", interval: 0, defaultProject: "inbox", nativePath: target.path, nativeProject: "inbox",
    };
    const before = { writes: processed.length, calls: payloads.length, opens: opened.length, files: files.length };
    assert.equal(prefs.connected, true);
    assert.equal(prefs.state.nativeEnabled, false);
    const conflict = /请选择其他目录或\[任务笔记目录\]的父目录亦可（为防止重复任务，复选框扫描会跳过\[任务笔记目录\]）$/;
    await assert.rejects(prefs.configure({ folder: "日记", nativePath: target.path }), conflict);
    await assert.rejects(prefs.countNative(target.path, "日记"), conflict);
    assert.match(await prefs.countNative(target.path, settings.folder), /1 篇笔记.*1 条任务.*0 条已完成/);
    assert.equal(processed.length, before.writes);
    assert.equal(payloads.length, before.calls);
    assert.equal(target.body, body);
    assert.equal(plugin.snapshot().tasks.length, 0);
    const enable = () => prefs.configure({ ...settings, nativeEnabled: true });
    plugin.actions.settings();
    controls.get("复选框扫描范围")!(target.path);
    controls.get("原生任务的目标清单")!("inbox");
    controls.get("与目标清单双向同步")!(true);
    await review("native", false);
    await idle();
    assert.equal(read('[data-kc-field="nativeEnabled"] input').checked, false);
    assert.match(read('[data-kc-field="nativeEnabled"] .kc-setting-feedback').textContent!, /保留原设置/);
    assert.equal(prefs.state.nativeEnabled, false);
    assert.equal(target.body, body);
    clickButton("关闭");
    const canceled = assert.rejects(enable(), /已保留原设置/);
    assert.match(await review("native", false), /预计新上传 1 条/);
    await canceled;
    assert.equal(prefs.state.nativeEnabled, false);
    assert.equal(target.body, body);
    const changed = assert.rejects(enable(), /确认期间/);
    await new Promise(resolve => setImmediate(resolve));
    target.body = body.replace("周会准备", "同数量的新内容");
    await review("native");
    await changed;
    assert.equal(prefs.state.nativeEnabled, false);
    assert.equal(processed.length, before.writes);
    target.body = body;
    const approved = enable();
    await review("native");
    await approved;
    assert.ok([...backups.values()].some(json => {
      const data = JSON.parse(json);
      return data.reason === "native" && data.files.some((f: TFile & {source: string}) => f.source === body);
    }));
    await idle();
    const stamped = target.body;
    const redirect = assert.rejects(prefs.configure({ ...settings, nativePath: other.path, nativeEnabled: true }), /已保留原设置/);
    await review("native", false);
    await redirect;
    assert.equal(prefs.state.nativePath, target.path);
    assert.equal(other.body, "- [ ] 范围之外");
    assert.equal((stamped.match(/kotaracal-task:/g) ?? []).length, 1);
    assert.equal(stamped.replace(/ <!-- kotaracal-task:[\w-]+ -->/, ""), body);
    assert.deepEqual(processed.slice(before.writes), [target]);
    assert.equal(payloads.length, before.calls, "仅手动同步时保存设置不上传");
    assert.equal(other.body, "- [ ] 范围之外");
    assert.equal(plugin.snapshot().tasks.length, 1);
    const [task] = plugin.snapshot().tasks;
    assert.equal(task.title, "周会准备");
    assert.equal(task.startDate, today);
    assert.equal(plugin.snapshot().nativeSources?.get(task.id), target.path + " · 第 3 行");
    click('[aria-label="查看任务 周会准备"]');
    await idle();
    assert.equal(opened.length, before.opens);
    assert.equal(doc.querySelector(".dc-source")?.textContent, target.path + " · 第 3 行");
    click('[aria-label="定位复选框"]');
    await idle();
    assert.deepEqual(jumps.at(-1), { file: target, line: 2 });
    doubleClickTask();
    await idle();
    assert.deepEqual(jumps.slice(-2), [{ file: target, line: 2 }, { file: target, line: 2 }]);
    assert.equal(opened.length, before.opens + 1, "复用同一篇源笔记的标签页");
    assert.equal(files.length, before.files);
    await sync();
    const cloudId = plugin.snapshot().tasks[0].id;
    assert.equal(cloudId, "server2");
    assert.equal(target.body, stamped);
    const savedRead = app.vault.cachedRead;
    app.vault.cachedRead = file => file === target ? Promise.reject(new Error("读取失败")) : savedRead(file);
    const callsBeforeFailure = payloads.length;
    click('[aria-label="立即同步"]');
    await (plugin as unknown as { queue: Promise<void> }).queue;
    await new Promise(resolve => setImmediate(resolve));
    assert.match(plugin.snapshot().error, /原生复选框本轮暂停/);
    assert.ok(payloads.length > callsBeforeFailure, "原生文件不可读时依然读取普通滴答任务");
    app.vault.cachedRead = savedRead;
    await sync();
    assert.equal(plugin.snapshot().tasks[0].id, cloudId);
    click('.dc-task input[type="checkbox"]');
    await idle();
    const completed = stamped.replace("[ ] 周会准备", "[x] 周会准备");
    assert.equal(target.body, completed);
    await sync();
    assert.equal(remote?.status, 2);
    assert.equal(plugin.snapshot().pending, 0);
    plugin.actions.settings();
    controls.get("复选框扫描范围")!(other.path);
    controls.get("与目标清单双向同步")!(false);
    clickButton("关闭");
    await idle();
    assert.equal(prefs.state.nativeEnabled, false);
    assert.equal(prefs.state.nativePath, target.path, "关闭设置时未完成的路径编辑不会重新启用同步");
    assert.equal(plugin.snapshot().tasks.length, 0);
    await sync();
    assert.equal(plugin.snapshot().tasks.length, 0);
    assert.equal(target.body, completed);
    const restore = enable();
    assert.match(await review("native"), /预计新上传 0 条/);
    await restore;
    await sync();
    assert.deepEqual(plugin.snapshot().tasks.map(task => task.id), [cloudId]);
    assert.equal(created, 2, "包含先前删除的普通任务和一条原生任务");
    assert.equal(target.body, completed);
    assert.equal(other.body, "- [ ] 范围之外");
    assert.equal(files.length, before.files);
    assert.equal(processed.filter(item => item === target).length, 2);
    assert.doesNotMatch(payloads.slice(before.calls).join(""), /私人段落|代码示例|范围之外|(?:kotaracal|dida)-task:|\^meeting|日记\/今日/);
    click(".dc-done input");
    click('[aria-label="查看任务 周会准备"]');
    click('.dc-detail [aria-label="删除任务"]');
    clickButton("取消");
    assert.equal(remote?.status, 2);
    click('.dc-detail [aria-label="删除任务"]');
    clickButton("从滴答删除");
    await idle();
    assert.equal(remote, null);
    await sync();
    assert.equal(plugin.snapshot().tasks.length, 0);
    assert.equal(created, 2, "删除后不重新导入保留的原生复选框");
    assert.equal(target.body, completed);
    click(".dc-done input");
  });

  await t.test("编辑任务时直接创建清单，保留草稿，收发清单改名和颜色", async () => {
    click('[aria-label="新建任务"]');
    read(".dida-name").value = "写好一半的标题";
    click('[aria-label="新建清单并选用"]');
    read('[name="project-name"]').value = "家庭计划";
    click('.dida-swatches [aria-label="松绿"]');
    click(".dida-project-default input");
    click(".dida-project-form [type=submit]");
    await idle();
    assert.equal(projects.length, 1);
    assert.equal(projects[0].color, "#208b77");
    assert.equal(plugin.preferences().state.defaultProject, "p1");
    assert.equal(read(".dida-name").value, "写好一半的标题");
    assert.equal(read(".dida-project-picker select").value, "p1");
    clickButton("取消");
    click('[aria-label="清单"]');
    click('[aria-label="编辑清单 家庭计划"]');
    read('[name="project-name"]').value = "旅行计划";
    click(".dida-project-form [type=submit]");
    await idle();
    assert.equal(projects[0].name, "旅行计划");
    assert.equal(projects[0].color, "#208b77");
    projects[0].name = "滴答端改名";
    await sync();
    assert.ok(doc.querySelector('[aria-label="添加到滴答端改名"]'));
    assert.ok(!doc.querySelector('[aria-label="编辑清单 收集箱"]'));
    click('[aria-label="新建清单"]');
    read('[name="project-name"]').value = "滴答端改名";
    click(".dida-project-form [type=submit]");
    await idle();
    assert.match(doc.querySelector(".dida-project-form [role=alert]")!.textContent!, /同名/);
    assert.equal(projects.length, 1);
    clickButton("取消");
  });

  await t.test("父任务已打开后添加子任务，点击原生双链按需补齐下一级", async () => {
    click('[aria-label="添加到滴答端改名"]');
    read(".dida-name").value = "筹备旅行";
    read(".dida-field textarea").value = "只有这一句描述";
    click('.dida-controls:last-child .dida-check input');
    click('form button[type="submit"]');
    await idle();
    const parent = files.find(f => f.path.endsWith("/筹备旅行.md"))!;
    assert.ok(parent);
    const addChild = async (parentTitle: string, title: string) => {
      const task = read('[aria-label="查看任务 ' + parentTitle + '"]');
      if (task.getAttribute("aria-expanded") !== "true") task.click();
      click('[aria-label="添加子任务"]');
      read(".dida-name").value = title;
      click('form button[type="submit"]');
      await idle();
    };
    await addChild("筹备旅行", "规划行程");
    const child = files.find(f => f.path.endsWith("/规划行程.md"))!;
    assert.ok(child);
    assert.ok(parent.body.includes("[[滴答任务/规划行程|规划行程]]"));
    assert.ok(child.body.includes("[[滴答任务/筹备旅行|筹备旅行]]"));
    assert.ok(parent.body.endsWith("---\n只有这一句描述"));
    assert.equal(opened.includes(child), false);
    await addChild("规划行程", "确定车次");
    assert.equal(files.some(f => f.path.endsWith("/确定车次.md")), false);
    onFileOpen(child);
    await idle();
    assert.ok(child.body.includes("[[滴答任务/确定车次|确定车次]]"));
    assert.equal(plugin.snapshot().tasks.find(task => task.title === "筹备旅行")!.content, "只有这一句描述");
    assert.ok(!JSON.stringify(saved).includes(secret));
  });

  await t.test("详情快捷编辑按需确认整组移动，单条可直接改期、改优先级和清单", async () => {
    const calls = payloads.length;
    const task = (title: string) => plugin.snapshot().tasks.find(item => item.title === title)!;
    const note = (title: string) => files.find(file => file.path.endsWith("/" + title + ".md"))!;
    const detail = (title: string) => {
      const trigger = read('[aria-label="查看任务 ' + title + '"]');
      if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
    };
    const quick = (label: string) => click('.dc-detail [aria-label="' + label + '"]');
    const single = "单独订房";
    click('[aria-label="添加到滴答端改名"]');
    read(".dida-name").value = single;
    click(".dida-controls:last-child .dida-check input");
    click('form button[type="submit"]');
    await idle();

    const tree = ["筹备旅行", "规划行程", "确定车次"].map(title => ({
      before: structuredClone(task(title)), markdown: note(title).body,
    }));
    detail("筹备旅行");
    quick("修改清单");
    quick("移至 收集箱");
    quick("取消");
    await idle();
    for (const { before, markdown } of tree) {
      assert.equal(task(before.title).projectId, "p1", "取消后不可移动");
      assert.match(markdown, /k-project: "p1"/);
      assert.equal(note(before.title).body, markdown);
    }
    detail("规划行程");
    quick("修改清单");
    quick("移至 收集箱");
    assert.match(read(".dc-move-hint").textContent!, /筹备旅行.*共 3 项/);
    quick("确认移动");
    await idle();
    for (const { before, markdown } of tree) {
      assert.deepEqual(task(before.title), { ...before, projectId: "inbox" });
      assert.equal(note(before.title).body, markdown.replace('k-project: "p1"', 'k-project: "inbox"'));
    }
    assert.equal(task(single).projectId, "p1", "同一清单的独立任务不随整组移动");
    assert.match(note(single).body, /k-project: "p1"/);

    detail(single);
    quick("修改日期");
    read('.dc-quick-date input[name="start"]').value = "2030-04-09";
    read('.dc-quick-date input[name="end"]').value = "2030-04-11";
    quick("应用");
    await idle();
    assert.equal(task(single).startDate, "2030-04-09");
    assert.equal(task(single).dueDate, "2030-04-12", "全天结束日按滴答约定不包含当天");
    assert.match(note(single).body, /k-start: "2030-04-09"/);
    assert.match(note(single).body, /k-due: "2030-04-12"/);
    detail(single);
    quick("修改优先级");
    quick("高优先级");
    await idle();
    assert.equal(task(single).priority, 5);
    assert.match(note(single).body, /k-priority: 5/);
    detail(single);
    quick("修改清单");
    quick("移至 收集箱");
    await idle();
    assert.equal(task(single).projectId, "inbox");
    assert.match(note(single).body, /k-project: "inbox"/);
    assert.equal(payloads.length, calls, "手动同步下本地草稿的快捷编辑不发起网络请求");
  });
  await t.test("详情删除子任务只处理确认范围，保留父项、其他任务和原文件，回收多余双链", async () => {
    const calls = payloads.length;
    const titles = () => plugin.snapshot().tasks.map(task => task.title).sort();
    const note = (name: string) => files.find(file => file.path.endsWith("/" + name + ".md"))!;
    click('[aria-label="查看任务 筹备旅行"]');
    click('[aria-label="删除子任务 规划行程"]');
    assert.equal(read(".dida-removal-list li").textContent, "确定车次");
    read("section:last-child .dida-field select").value = "keep";
    clickButton("移除本地草稿");
    assert.equal(titles().length, 4);
    click('[aria-label="同时删除子任务"]');
    clickButton("移除本地草稿");
    await idle();
    assert.deepEqual(titles(), ["筹备旅行", "单独订房"].sort());
    assert.doesNotMatch(note("筹备旅行").body, /规划行程/);
    assert.doesNotMatch(note("规划行程").body, /筹备旅行|确定车次/);
    assert.ok(note("确定车次"));
    assert.ok(note("筹备旅行").body.endsWith("只有这一句描述"));
    assert.equal(payloads.length, calls);
  });
  await t.test("云端有未列出的子任务时整组暂停，再次核实后先删后代，最后删除选中项", async () => {
    const state = plugin.preferences().state;
    const template = state.entries[0].task;
    const group = ["p", "c", "g"].map((id, i, ids) => ({
      ...template, id, title: "模拟任务" + id, parentId: ids[i - 1],
    }));
    for (const task of group) state.entries.push({ task, base: task });
    const cloud = new Map(group.map(task => [task.id, task]));
    const removed: string[] = [];
    Object.assign(plugin, { api: () => ({
      tasks: async () => [...cloud.values()],
      get: async (_p: string, id: string) => cloud.get(id),
      remove: async (_p: string, id: string) => { removed.push(id); cloud.delete(id); },
    }) });
    const submit = async () => {
      plugin.actions.remove!("p");
      click('[aria-label="同时删除子任务"]');
      clickButton("从滴答删除");
      await idle();
    };
    cloud.set("unknown", { ...group[2], id: "unknown" });
    await submit();
    assert.deepEqual(removed, []);
    assert.match(read("section:last-child .dida-error").textContent!, /未列出的子任务/);
    clickButton("取消");
    cloud.delete("unknown");
    await submit();
    assert.deepEqual(removed, ["g", "c", "p"]);
    assert.equal(plugin.snapshot().tasks.length, 2);
  });
  await t.test("Changing the interface language preserves command IDs, sync settings, tasks and note paths", async () => {
    const before = plugin.snapshot().tasks.map(task => structuredClone(task));
    const paths = files.map(file => file.path);
    const calls = payloads.length;
    const ids = [...commandNames.keys()].sort();
    const reload = async () => {
      await pane.onClose();
      plugin.onunload();
      commandNames.clear();
      controls.clear();
      plugin = new Constructor();
      await plugin.onload();
      await pane.onOpen();
      await idle();
      assert.deepEqual([...commandNames.keys()].sort(), ids);
    };
    plugin.actions.settings();
    controls.get("界面语言")!("en");
    await idle();
    assert.equal(saved?.language, "en");
    clickButton("关闭");
    await reload();
    assert.equal(commandNames.get("open-month"), "Open month view");
    assert.equal(commandNames.get("guide"), "Open user guide");
    assert.equal(read("main .dida-cal").lang, "en-US");
    assert.equal(plugin.preferences().state.folder, "滴答任务");
    assert.equal(plugin.snapshot().projects.find(project => project.id === "inbox")?.name, "Inbox");
    assert.equal(plugin.preferences().connected, true);
    plugin.actions.settings();
    assert.match(read('[data-kc-field="notePrefix"] .kc-prefix-help').textContent!,
      /Markdown files.*new vault.*todo-id.*todo-.*k-/);
    controls.get("Interface language")!("auto");
    await idle();
    assert.equal(saved?.language, "auto");
    clickButton("Close");
    await reload();
    assert.equal(read("main .dida-cal").lang, "zh-CN");
    assert.equal(commandNames.get("open-month"), "打开月视图");
    assert.equal(plugin.snapshot().projects.find(project => project.id === "inbox")?.name, "收集箱");
    assert.deepEqual(plugin.snapshot().tasks, before);
    assert.deepEqual(files.map(file => file.path), paths);
    assert.equal(payloads.length, calls);
  });
  await t.test("旧版本升级后，即使新笔记只同步属性，也要在上传已有正文前确认", async () => {
    await pane.onClose();
    plugin.onunload();
    const previous = saved!;
    delete previous.uploads;
    previous.interval = 5;
    previous.newNoteMode = "property";
    previous.nativeEnabled = false;
    assert.ok(previous.entries.some(entry => files.some(file => file.path === entry.path &&
      file.body.includes('k-description-mode: "body"'))));
    const calls = payloads.length;
    const originals = files.map(file => file.body);
    plugin = new Constructor();
    await plugin.onload();
    await pane.onOpen();
    await review("body", false);
    const queued = plugin as unknown as { queue: Promise<void>; sync(): void };
    await queued.queue;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(plugin.snapshot().error, "");
    assert.match(plugin.snapshot().paused!, /同步已暂停/);
    assert.ok(doc.querySelector('[data-state="paused"] .dc-status:not(.dc-warning)'));
    queued.sync();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelector("[data-upload]"), null);
    assert.equal(payloads.length, calls);
    assert.deepEqual(files.map(file => file.body), originals);
    plugin.actions.sync();
    await review("body", false);
    await queued.queue;
    assert.equal(payloads.length, calls);
  });
  await pane.onClose();
  plugin.onunload();

  await t.test("选择同步方式不改变日历，未连接滴答时可独立创建和同步 DAV 清单任务", async () => {
    const calls = payloads.length;
    saved = { ...emptyState(), interval: 0 };
    let object = "", href = "", revisions = 0;
    const requests: string[] = [];
    davRequest = async req => {
      assert.equal(req.headers.Authorization, "Basic " + btoa("example:example-only"));
      requests.push(req.method);
      const response = (path: string, tag: string) =>
        '<d:response><d:href>' + path + '</d:href><d:propstat><d:prop><d:getetag>"' + tag +
        '"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
      if (req.method === "PROPFIND") return { status: 207, headers: {} as Record<string, string>,
        text: '<d:multistatus xmlns:d="DAV:">' + response("/tasks/", "root") +
          (object ? response(href, String(revisions)) : "") + "</d:multistatus>" };
      if (req.method === "PUT") {
        if (object) assert.equal(req.headers["If-Match"], '"' + revisions + '"');
        else assert.equal(req.headers["If-None-Match"], "*");
        object = req.body!;
        href = req.url;
        revisions++;
        return { status: 201, headers: {} as Record<string, string>, text: "" };
      }
      assert.equal(req.method, "GET");
      assert.equal(req.url, href);
      return { status: 200, headers: { etag: '"' + revisions + '"' }, text: object };
    };
    Object.assign(globalThis, { DOMParser: window.DOMParser });
    const manager = new DavAccounts(saved, app.secretStorage, davRequest, async () => {});
    const list = await manager.add({ kind: "webdav", name: "私有计划", url: "https://fixture.example.org/tasks/",
      username: "example", password: "example-only" });
    plugin = new Constructor();
    await plugin.onload();
    await pane.onOpen();
    await idle();
    plugin.actions.settings();
    const selectMethod = controls.get("双向同步方式")!;
    const panels = [...doc.querySelectorAll<HTMLElement>(".dida-service")];
    assert.equal(panels.length, 2);
    selectMethod("caldav");
    assert.ok(panels[0].hidden && !panels[1].hidden);
    selectMethod("dida");
    assert.ok(!panels[0].hidden && panels[1].hidden);
    selectMethod("webdav");
    controls.get("默认清单")!(list.id);
    await idle();
    clickButton("关闭");
    assert.equal(plugin.preferences().connected, false);
    assert.equal(plugin.snapshot().connected, true);
    assert.equal(plugin.preferences().state.syncMethod, "webdav");
    plugin.actions.create("2026-12-13");
    read(".dida-name").value = "DAV only";
    read(".dida-field textarea").value = "同步测试";
    click('form button[type="submit"]');
    await idle();
    assert.equal(revisions, 0);
    await sync();
    assert.equal(JSON.parse(object).task.title, "DAV only");
    assert.doesNotMatch(object, /private-property|example-only|\.md|secretId/);
    const task = plugin.snapshot().tasks[0];
    assert.equal(task.projectId, list.id);
    assert.ok(task.id.startsWith(list.id + ":"));
    const update = JSON.parse(object);
    update.task.title = "服务器修改";
    object = JSON.stringify(update);
    revisions++;
    await sync();
    assert.equal(plugin.snapshot().tasks[0].title, update.task.title);
    plugin.actions.toggle(task.id);
    await idle();
    await sync();
    assert.equal(JSON.parse(object).task.status, 2);
    plugin.actions.toggle(task.id);
    await idle();
    await sync();
    assert.equal(JSON.parse(object).task.status, 0);
    assert.equal(payloads.length, calls);
    assert.equal(requests.filter(m => m === "PUT").length, 3);
    plugin.actions.open(task.id);
    await idle();
    const linked = files.find(file => linkedId(file.body) === task.id)!;
    assert.ok(linked.body.endsWith("---\n同步测试"));
    linked.body = linked.body.replace("同步测试", "正文编辑");
    await sync();
    assert.equal(JSON.parse(object).task.content, "正文编辑");
    const serverCopy = JSON.parse(object);
    serverCopy.task.content = "远端正文";
    object = JSON.stringify(serverCopy);
    revisions++;
    await sync();
    assert.ok(linked.body.endsWith("---\n远端正文"));
    assert.equal(payloads.length, calls);
    // Enabling Dida again never changes the selected DAV list, submits
    // its notes to Dida, or treats its remote entries as missing.
    const both = plugin.preferences().configure({ folder: "滴答任务", interval: 0, defaultProject: list.id }, secret);
    await review("body");
    await both;
    await sync();
    assert.equal(plugin.preferences().state.defaultProject, list.id);
    assert.equal(plugin.snapshot().projects.filter(p => p.id === list.id).length, 1);
    assert.ok(payloads.length > calls);
    assert.doesNotMatch(payloads.slice(calls).join(""), /正文编辑|远端正文|dav:|DAV only/);
    const beforeDisconnect = payloads.length;
    await plugin.preferences().configure({ folder: "", defaultProject: "inbox", interval: 5 }, "");
    assert.equal(plugin.preferences().connected, false);
    assert.equal(plugin.snapshot().connected, true);
    assert.equal(plugin.preferences().state.defaultProject, list.id);
    await sync();
    assert.equal(payloads.length, beforeDisconnect);
    assert.equal(plugin.snapshot().tasks[0].id, task.id);
    // The post-disconnect destination must be explicit in the still-open
    // settings view, rather than showing a stale target or picking another.
    const prefs = plugin.preferences();
    const scope = new TFile("DAV scope.md", "No checkboxes in this test");
    files.push(scope);
    const enable = prefs.configure({ nativeEnabled: true, nativePath: scope.path, nativeProject: list.id });
    await review("native");
    await enable;
    plugin.actions.settings();
    const destination = read('[data-kc-field="nativeProject"] select');
    assert.equal(destination.value, list.id);
    clickButton("管理清单");
    clickButton("断开连接");
    clickButton("断开连接");
    await idle();
    read(".dida-dav").parentElement!.dispatchEvent(new window.Event("host-close"));
    assert.equal(destination.value, "");
    assert.equal(destination.querySelectorAll("option").length, 1);
    assert.match(read('[data-kc-field="nativeProject"] .dida-error').textContent!, /目标清单不可用/);
    assert.equal(prefs.state.nativeProject, list.id);
    controls.get("与目标清单双向同步")!(false);
    await idle();
    assert.equal(prefs.state.nativeEnabled, false);
    clickButton("关闭");
    await pane.onClose();
    plugin.onunload();
    Reflect.deleteProperty(globalThis, "DOMParser");
  });
  await t.test("恢复前不读取停用口令，拒绝、重连、创建本地清单、重载、异账号拦截和断开均隔离数据", async () => {
    const id = "dida-calendar-" + crypto.randomUUID();
    secrets.set(id, secret);
    inboxIdentity = "inbox725";
    const old = localWorkspace({ ...emptyState(), secretId: id, uploads: { body: true }, interval: 5,
      entries: [{ task: { ...draft("inbox", ""), title: "原账号待传" } }] });
    old.state.entries.push({ task: { ...draft("local:inbox", ""), title: "本地任务" } });
    old.state.interval = 0;
    saved = old.cache();
    const calls = payloads.length;
    plugin = new Constructor();
    await plugin.onload();
    await pane.onOpen();
    await idle();
    assert.equal(plugin.preferences().connected, false);
    assert.deepEqual(plugin.snapshot().tasks.map(item => item.title), ["本地任务"]);
    plugin.actions.settings();
    controls.get("双向同步方式")!("dida");
    assert.equal(reads.includes(id), false);
    assert.equal(payloads.length, calls);
    clickButton("使用已保存的口令重新连接");
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(reads.includes(id));
    assert.ok(payloads.slice(calls).every(text => text === ""));
    click('[data-upload="body"]');
    assert.equal(read(".dida-upload-review .mod-cta").disabled, true);
    clickButton("取消");
    await idle();
    assert.equal(plugin.preferences().connected, false);
    assert.equal(plugin.snapshot().tasks.length, 1);
    assert.equal(secrets.get(id), secret);
    clickButton("使用已保存的口令重新连接");
    await new Promise(resolve => setImmediate(resolve));
    click('[data-upload="account"]');
    click('[data-upload="body"]');
    clickButton("确认并保存");
    await idle();
    assert.equal(plugin.preferences().connected, true);
    assert.equal(plugin.preferences().state.didaInbox, inboxIdentity);
    assert.equal(plugin.preferences().state.defaultProject, "local:inbox");
    assert.deepEqual(plugin.snapshot().tasks.map(item => item.title), ["本地任务", "原账号待传"]);
    assert.equal(plugin.snapshot().pending, 1);
    assert.ok(!JSON.stringify(saved).includes(secret));
    clickButton("关闭");
    const count = payloads.length;
    plugin.actions.createProject!();
    assert.equal(read("[name=project-location]").value,"local");
    const sharedName = projects[0].name;
    read('[name=project-name]').value = sharedName;
    click(".dida-project-form [type=submit]");
    await idle();
    const local = plugin.snapshot().projects.find(p => p.name === sharedName && p.id.startsWith("local:"))!;
    assert.ok(local.id.startsWith("local:"));
    plugin.actions.editProject!(local.id);
    read('[name=project-name]').value = "本机工作";
    click(".dida-project-form [type=submit]");
    await idle();
    assert.equal(payloads.length, count);
    await pane.onClose();
    plugin.onunload();
    plugin = new Constructor();
    await plugin.onload();
    await pane.onOpen();
    await idle();
    assert.equal(plugin.snapshot().projects.find(p => p.id === local.id)?.name, "本机工作");
    assert.equal(plugin.snapshot().tasks.length, 2);
    const settings = { interval: 0, folder: "KotaraCal", defaultProject: "inbox" };
    inboxIdentity = "inbox808";
    await assert.rejects(plugin.preferences().configure(settings, secret), /账号不符/);
    assert.equal(plugin.preferences().state.didaInbox, "inbox725");
    assert.equal(secrets.get(id), secret);
    const shared = { ...draft("p1", ""), title: "共享清单中的任务", id: "shared" };
    const entries = plugin.preferences().state.entries;
    entries.push({ task: shared, base: shared });
    plugin.actions.remove!(shared.id);
    clickButton("从滴答删除");
    await idle();
    assert.match(read("section:last-child .dida-error").textContent!, /账号不符/);
    assert.equal(entries.at(-1)?.task.id, shared.id);
    clickButton("取消");
    entries.pop();
    assert.ok(payloads.slice(calls).every(text => !text));
    assert.equal(plugin.preferences().connected, true);
    await plugin.preferences().configure(settings);
    plugin.actions.settings();
    controls.get("任务笔记目录")!("/invalid");
    clickButton("断开滴答清单");
    await idle();
    clickButton("关闭");
    assert.equal(plugin.preferences().connected, false);
    assert.equal(plugin.preferences().state.defaultProject,"local:inbox");
    assert.equal(secrets.get(id), "");
    assert.equal(plugin.snapshot().tasks.length, 2);
    await pane.onClose();
    plugin.onunload();
  });
  await t.test("新口令替换停用的密钥引用，保存失败保留旧口令，成功后再清除", async () => {
    const oldKey = "dida-calendar-" + crypto.randomUUID();
    secrets.set(oldKey, "inactive-mock");
    const old = localWorkspace({ ...emptyState(), secretId: oldKey, interval: 0 });
    saved = old.cache();
    plugin = new Constructor();
    await plugin.onload();
    await pane.onOpen();
    await idle();
    const settings = { interval: 0, folder: "KotaraCal", defaultProject: "local:inbox", newNoteMode: "property" as const };
    storageFails = true;
    try {
      await assert.rejects(plugin.preferences().configure(settings, secret), /Storage unavailable/);
    } finally {
      storageFails = false;
    }
    assert.equal(saved.secretId, oldKey);
    assert.equal(secrets.get(oldKey), "inactive-mock");
    assert.equal(plugin.preferences().canResume, true);
    await plugin.preferences().configure(settings, secret);
    const activeKey = plugin.preferences().state.secretId!;
    assert.notEqual(activeKey, oldKey);
    assert.equal(saved.secretId, activeKey);
    assert.equal(secrets.get(activeKey), secret);
    assert.equal(secrets.get(oldKey), "");
    assert.equal(reads.includes(oldKey), false);
    assert.equal(plugin.preferences().canResume, false);
    await pane.onClose();
    plugin.onunload();
  });
});
