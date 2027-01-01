// Run from the repository root with node --test android/tests/ui.test.mjs.
// The app scripts run in an isolated document. No network, credentials or Android device are needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const asset = name => readFileSync(new URL("../app/src/main/assets/" + name, import.meta.url), "utf8");
const html = asset("index.html"), logic = asset("tasks.js"), script = asset("mobile.js");
const today = "2026-12-16", tomorrow = "2026-12-17";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const copy = value => JSON.parse(JSON.stringify(value));

// The bridge uses serialized values, just as the real JavaScript interface does.
// Its resolve method supplies a simulated result. The Java tests cover the merge itself.
function boot(t, { setup, demo = false, language = "en-US", raw = "" } = {}) {
  const errors = [], console = new VirtualConsole();
  console.on("jsdomError", e => errors.push(e.message));
  const { window: w } = new JSDOM(html, {
    url: "https://example.invalid/index.html", runScripts: "outside-only", virtualConsole: console,
  });
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  const DateImpl = w.Date;
  let now = new DateImpl(2026, 11, 16, 12).getTime();
  w.Date = class extends DateImpl {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  Object.defineProperty(w.navigator, "language", { value: language });
  w.eval(logic);
  const T = w.Tasks, doc = w.document;
  const calls = { writes: 0, sync: [], resolve: [], notifications: 0, license: 0 };
  const host = { writable: true, accept: true, raw: setup ? JSON.stringify(setup(T)) : raw };
  if (!demo) w.Kotara = {
    read: () => host.raw,
    store(text) {
      if (!host.writable) return false;
      calls.writes++;
      host.raw = text;
      return true;
    },
    sync(id) { calls.sync.push(id); },
    resolve(id, uid, local) {
      calls.resolve.push([id, uid, local]);
      if (!host.accept) return false;
      const s = JSON.parse(host.raw), l = s.lists.find(x => x.id === id);
      const index = l.tasks.findIndex(x => x.uid === uid), row = l.tasks[index];
      if (local) {
        delete row._davRemote;
        if(l._davKind==="dida"){delete row._didaMoved;delete row._didaUncertain;}
      }
      else if (row._davRemote === null) {
        if(l._davKind==="dida")for(const child of l.tasks)if(child.parentUid===uid)delete child.parentUid;
        l.tasks.splice(index, 1);
      }
      else l.tasks[index] = row._davRemote;
      host.raw = JSON.stringify(s);
      return true;
    },
    notifications() { calls.notifications++; },
    license() { calls.license++; },
  };
  w.eval(script);
  function el(selector) {
    const node = doc.querySelector(selector);
    assert.ok(node, "Missing " + selector);
    return node;
  }
  function click(action, key) {
    const scope = el("#sheet").hidden ? el("#shell") : el("#sheet");
    const button = [...scope.querySelectorAll("[data-act]")].find(b =>
      b.dataset.act === action && (key === undefined || b.dataset.key === key));
    assert.ok(button, "Missing " + action + " (" + (key || "") + ")");
    button.click();
  }
  function set(selector, value) {
    const node = el(selector);
    node.value = value;
    assert.equal(node.value, value);
    node.dispatchEvent(new w.Event("input", { bubbles: true }));
    if(node.tagName==="SELECT")node.dispatchEvent(new w.Event("change", { bubbles: true }));
  }
  function add(name, parent) {
    if (parent) click("child", parent);
    else click("new");
    set("#taskTitle", name);
    click("saveTask");
  }
  const state = () => JSON.parse(demo ? w.localStorage.getItem("kc-preview") : host.raw);
  const list = () => state().lists[0];
  const key = n => list().id + "/" + list().tasks[n].uid;
  function nextDay() { now = new DateImpl(2026, 11, 17, 12).getTime(); doc.dispatchEvent(new w.Event("visibilitychange")); }
  return { w, T, doc, host, calls, state, list, key, el, click, set, add, nextDay };
}

test("A new native installation starts empty, writes once and makes no connection", t => {
  const { doc, list, calls, state, w, click } = boot(t, { language: "zh-CN" });
  assert.deepEqual([...doc.scripts].map(s => s.getAttribute("src")), ["tasks.js", "mobile.js"]);
  assert.match(doc.querySelector("meta[http-equiv]").content, /connect-src 'none'/);
  assert.equal(doc.documentElement.lang, "zh-CN");
  assert.equal(state().version, 1);
  assert.match(list().id, uuid);
  assert.deepEqual(list().tasks, []);
  assert.equal(calls.writes, 1);
  assert.equal(w.goBack(), false);
  click("settings");
  click("license");
  assert.equal(calls.license, 1);
  assert.equal(w.goBack(), true);
  assert.deepEqual(calls.sync, []);
  assert.equal(w.localStorage.length, 0);
});

test("No bridge means local demo data only, without notifications or remote writes", t => {
  const { click, doc, el, state, add } = boot(t, { demo: true });
  assert.ok(el("#bar .demo"));
  assert.ok(doc.querySelectorAll("#page article").length);
  click("new");
  assert.equal(doc.querySelector("#remind"), null);
  click("close");
  add("Browser example");
  assert.ok(state().lists[0].tasks.some(r => r.task.title === "Browser example"));
  click("tab", "lists");
  click("sync");
  assert.match(el("#toast").textContent, /Android/);
  assert.ok(el("#sheet").hidden);
});

test("Bad input and failed persistence keep the original storage intact", t => {
  for (const raw of ['{"broken"', '{"version":99,"lists":[]}']) {
    const { calls, el, host } = boot(t, { raw });
    assert.equal(calls.writes, 0);
    assert.equal(host.raw, raw);
    assert.match(el("#shell").textContent, /retained/i);
  }
  const { host, click, el, list, add } = boot(t);
  host.writable = false;
  add("Unsaved");
  assert.deepEqual(list().tasks, []);
  assert.equal(el("#taskTitle").value, "Unsaved");
  host.writable = true;
  click("saveTask");
  assert.equal(list().tasks.length, 1);
  assert.equal(boot(t, { raw: host.raw }).el("article b").textContent, "Unsaved");
});

test("Task editor leaves room for the caret and keeps the save bar outside the scrolling form", t => {
  const { w, click, doc, el } = boot(t, { language:"zh-CN" });
  const css=doc.createElement("style");
  css.textContent=asset("mobile.css");
  doc.head.append(css);
  click("new");
  const title=el("#taskTitle"), notes=el("#content");
  assert.equal(doc.activeElement,title);
  for (const input of [title,notes]) {
    input.focus();
    const style=w.getComputedStyle(input);
    assert.ok(parseFloat(style.paddingLeft)>=12 && parseFloat(style.paddingRight)>=12);
    assert.ok(parseFloat(style.paddingTop)>=8 && parseFloat(style.paddingBottom)>=8);
    assert.ok(input.getAttribute("aria-label"));
  }
  assert.equal(el("#dueTime").getAttribute("aria-label"),"截止时间");
  assert.equal(el("#startTime").getAttribute("aria-label"),"开始时间");
  assert.ok(el(".task-editor .fields + footer [data-act=saveTask]"));
  assert.equal(el("#remind").getAttribute("role"),"switch");
});

test("Task editor shortcuts, priority and keyboard navigation leave IME composition alone", t => {
  const { w, click, doc, el, list, set }=boot(t);
  const enter=(input,isComposing=false)=>input.dispatchEvent(new w.KeyboardEvent("keydown",{
    key:"Enter",bubbles:true,cancelable:true,isComposing
  }));
  click("new");
  const title=el("#taskTitle");
  set("#taskTitle","Test");
  enter(title,true);
  assert.equal(doc.activeElement,title);
  enter(title);
  assert.equal(doc.activeElement,el("#content"));
  const selected=".shortcuts [aria-pressed=true]";
  assert.equal(el(selected).dataset.key,today);
  click("setDate",tomorrow);
  assert.equal(el(selected).dataset.key,tomorrow);
  set("#due",today);
  assert.equal(el(selected).dataset.key,today);
  click("setDate","");
  assert.equal(doc.querySelector(selected),null);
  set("#priority","5");
  assert.equal(el("#priority").parentElement.dataset.priority,"5");
  click("addItem");
  const first=el(".item input[type=text]");
  set(".item input[type=text]","One");
  enter(first,true);
  assert.equal(doc.querySelectorAll(".item").length,1);
  enter(first);
  assert.equal(doc.querySelectorAll(".item").length,2);
  const last=el(".item:last-child input[type=text]");
  assert.equal(doc.activeElement,last);
  enter(last);
  assert.equal(doc.querySelectorAll(".item").length,2);
  click("saveTask");
  assert.deepEqual(list().tasks[0].task.items.map(i=>i.title),["One"]);
});

test("Create, edit and reopen a v1 task without losing checklist IDs or tags", t => {
  const { set, el, doc, list, key, click } = boot(t);
  click("new");
  click("saveTask");
  assert.equal(doc.activeElement, el("#taskTitle"));
  assert.equal(list().tasks.length, 0);
  set("#taskTitle", "  Record interview  ");
  set("#content", "Intro\n- [ ] Credits");
  set("#priority", "5");
  set("#tags", "radio, podcast，radio");
  for (const name of ["Guest", "Questions", "Discard"]) {
    click("addItem");
    set(".item:last-child input[type=text]", name);
  }
  el(".item:last-child button").click();
  el(".item input[type=checkbox]").click();
  click("saveTask");
  const r = list().tasks[0];
  assert.equal(r.schema, "kotaracal.task.v1");
  assert.match(r.uid, uuid);
  assert.equal(r.task.title, "Record interview");
  assert.equal(r.task.content, "Intro\n- [ ] Credits");
  assert.equal(r.task.priority, 5);
  assert.equal(r.task.status, 0);
  assert.deepEqual(r.task.tags, ["radio", "podcast"]);
  assert.deepEqual(r.task.items.map(i => [i.title, i.status]), [["Guest", 1], ["Questions", 0]]);
  assert.match(el("article small").textContent, /1\/2/);
  click("edit", key(0));
  assert.ok(el("#list").disabled);
  set("#taskTitle", "Publish");
  el(".item:last-child input[type=checkbox]").click();
  click("saveTask");
  const changed = list().tasks[0];
  assert.equal(changed.uid, r.uid);
  assert.deepEqual(changed.task.items.map(i => i.id), r.task.items.map(i => i.id));
  assert.equal(changed.task.items[1].status, 1);
  click("toggle", key(0));
  click("mode", "done");
  assert.equal(list().tasks[0].task.status, 2);
  assert.equal(el(".done b").textContent, "Publish");
  click("toggle", key(0));
  assert.equal(list().tasks[0].task.status, 0);
  assert.equal(doc.querySelector(".done"), null);
});

test("Nested tasks share a list, delete together and can be restored before sync", t => {
  const { add, key, list, click, el, doc } = boot(t);
  add("Root");
  add("Child", key(0));
  add("Grandchild", key(1));
  add("Independent");
  const rows = list().tasks;
  assert.equal(rows[1].parentUid, rows[0].uid);
  assert.equal(rows[2].parentUid, rows[1].uid);
  click("tab", "lists");
  click("pick", list().id);
  assert.equal(el("article.depth2 b").textContent, "Grandchild");
  click("edit", key(0));
  click("delete");
  assert.match(el("#sheet").textContent, /2 subtasks/);
  click("close");
  assert.ok(list().tasks.every(r => !r.deleted));
  assert.equal(el("#taskTitle").value,"Root");
  click("delete");
  click("remove");
  assert.deepEqual(list().tasks.map(r => !!r.deleted), [true, true, true, false]);
  assert.equal(doc.querySelectorAll("article").length, 1);
  click("settings");
  click("trash");
  click("restore", key(0));
  click("restore", key(1));
  click("close");
  assert.equal(list().tasks[1].parentUid, rows[0].uid);
  assert.ok(!list().tasks[0].deleted && list().tasks[2].deleted);
});

test("Cancelling deletion keeps the task draft, dirty state, checklist and scroll position", t=>{
  const {click,el,set,add,key,list,w}=boot(t);
  add("Original");
  click("edit",key(0));
  set("#taskTitle","Draft");
  click("addItem");
  set(".item input[type=text]","Pending");
  el(".fields").scrollTop=135;
  click("delete");
  el('footer [data-act=close]').click();
  assert.equal(el("#taskTitle").value,"Draft");
  assert.equal(el(".fields").scrollTop,135);
  click("delete");
  assert.equal(w.goBack(),true);
  assert.equal(el(".item input[type=text]").value,"Pending");
  assert.equal(list().tasks[0].task.title,"Original");
  click("close");
  click("stay");
  click("saveTask");
  assert.equal(list().tasks[0].task.title,"Draft");
  assert.equal(list().tasks[0].task.items[0].title,"Pending");
});

test("Cancel and hardware back preserve an edited draft until explicit discard", t => {
  const { click, set, el, w, list } = boot(t);
  click("new");
  set("#taskTitle", "Unfinished");
  assert.equal(w.goBack(), true);
  click("stay");
  assert.equal(el("#taskTitle").value, "Unfinished");
  click("close");
  click("discard");
  assert.ok(el("#sheet").hidden);
  assert.deepEqual(list().tasks, []);
});

test("Lists, locale and theme persist without changing task identity", t => {
  const { click, set, state, el, doc, add, host, w } = boot(t);
  click("tab", "lists");
  click("newList");
  set("#listName", state().lists[0].name);
  click("saveList");
  assert.equal(state().lists.length, 1);
  set("#listName", "Research");
  click("saveList");
  const id = state().lists[1].id;
  click("pick", id);
  add("Review");
  const uid = state().lists[1].tasks[0].uid;
  assert.ok(w.goBack());
  click("rename", id);
  set("#listName", "研究");
  click("saveList");
  click("settings");
  set("#locale", "zh");
  assert.equal(state().locale,"zh");
  assert.equal(el("#title").textContent,"设置");
  set("#theme", "dark");
  assert.equal(state().theme,"dark");
  click("close");
  assert.equal(doc.documentElement.lang, "zh-CN");
  assert.equal(doc.documentElement.dataset.theme, "dark");
  assert.match(el("#page").textContent, /我的清单/);
  const reload = boot(t, { raw: host.raw });
  assert.equal(reload.state().lists[1].name, "研究");
  assert.equal(reload.state().lists[1].tasks[0].uid, uid);
  assert.equal(reload.doc.documentElement.lang, "zh-CN");
});

test("Silver is last, saved locally, and old list bindings survive changing preferences", t => {
  const {click,set,doc,el,host,state,calls}=boot(t,{setup(T){
    const s=T.fresh("Work");
    s.calendarMode="scroll";
    const l=s.lists[0];
    Object.assign(l,{_davAccount:"device-binding",_davKind:"dida",_didaProject:"work"});
    l.tasks.push({...T.doc("Undated",""),_didaId:"test-id"});
    return s;
  }});
  const before=state();
  click("settings");
  assert.equal(doc.querySelector("[data-act=saveSettings]"),null);
  assert.deepEqual([...el("#theme").options].map(o=>o.value),["auto","light","dark","silver"]);
  set("#theme","silver");
  assert.equal(doc.documentElement.dataset.theme,"silver");
  assert.equal(el("#sheet").hidden,false);
  assert.deepEqual(state(),{...before,theme:"silver"});
  click("manageLists");
  assert.equal(el("#sheet").hidden,true);
  assert.match(el(".listCard").textContent,/Work/);
  assert.deepEqual(calls.sync,[]);
  assert.equal(calls.notifications,0);
  const reload=boot(t,{raw:host.raw});
  assert.equal(reload.doc.documentElement.dataset.theme,"silver");
  reload.click("mode","later");
  assert.match(reload.el("#page").textContent,/Undated/);
  reload.click("tab","calendar");
  assert.ok(reload.el(".week-scroll"));
});

test("Failed preference changes restore the active selection and show the error next to it", t => {
  const {click,set,doc,el,host,state,calls}=boot(t);
  click("settings");
  const original=host.raw;
  host.writable=false;
  for(const [id,value] of [["locale","zh"],["theme","silver"]]){
    set("#"+id,value);
    assert.equal(el("#"+id).value,state()[id]);
    assert.equal(el("#"+id).getAttribute("aria-invalid"),"true");
    assert.match(el("#"+id+"-error").textContent,/Save failed/);
    assert.equal(host.raw,original);
  }
  assert.equal(doc.documentElement.lang,"en");
  assert.equal(doc.documentElement.dataset.theme,"auto");
  host.writable=true;
  set("#theme","silver");
  assert.equal(el("#theme-error").hidden,true);
  assert.equal(el("#theme").hasAttribute("aria-invalid"),false);
  assert.equal(state().theme,"silver");
  assert.deepEqual(calls.sync,[]);
});

test("Calendar cells follow Monday, leap days and year boundaries", t => {
  const { T, click, doc, el, list } = boot(t);
  assert.equal(T.day(), today);
  assert.equal(T.add("2024-02-28", 1), "2024-02-29");
  assert.equal(T.add("2025-12-31", 1), "2026-01-01");
  assert.equal(T.cells("2021-02-02", false).length, 28);
  const feb = T.cells("2024-02-20", false);
  assert.equal(feb[0], "2024-01-29");
  assert.ok(feb.includes("2024-02-29"));
  assert.equal(T.cells("2025-12-31", true)[6], "2026-01-04");
  click("tab", "calendar");
  assert.deepEqual([...doc.querySelectorAll(".cal-tabs [data-act=view]")].map(b=>b.dataset.key),["month","week"]);
  assert.equal(el('[data-act="flow"][role="switch"]').getAttribute("aria-checked"),"false");
  const checkMonth=day=>assert.deepEqual([...doc.querySelectorAll(".paged .date-cell")].map(cell=>cell.dataset.date),
    Array.from(T.cells(day,false)));
  checkMonth(today);
  click("next");
  assert.ok(doc.querySelector('[data-key="2027-01-05"]'));
  checkMonth("2027-01-01");
  click("next");
  checkMonth("2027-02-01");
  assert.equal(doc.querySelectorAll(".paged .week-row").length,4);
  for(let i=0;i<3;i++)click("next");
  checkMonth("2027-05-01");
  assert.equal(doc.querySelectorAll(".paged .week-row").length,6);
  click("prev");
  checkMonth("2027-04-01");
  click("today");
  assert.equal(el(".paged .is-today.is-selected").dataset.date,today);
  click("view","week");
  assert.equal(doc.querySelector('[data-act="flow"]'),null);
  assert.equal(doc.querySelectorAll(".grid button").length, 7);
  click("day", tomorrow);
  click("new");
  assert.equal(el("#due").value, tomorrow);
  click("setDate", "");
  assert.equal(el("#due").value, "");
  click("setDate", today);
  click("close");
  click("discard");
  assert.deepEqual(list().tasks, []);
});

test("Old month, week and scroll preferences open without writes and survive switching via Week", t=>{
  for(const mode of ["month","week","scroll"]){
    const {click,doc,host,el,calls,state}=boot(t,{setup(T){
      return {...T.fresh("Work"),calendarMode:mode};
    }});
    const original=host.raw;
    click("tab","calendar");
    assert.equal(host.raw,original);
    assert.equal(calls.writes,0);
    if(mode!=="week"){
      assert.ok(el(mode==="scroll"?".week-scroll.flow":".week-scroll.paged"));
      assert.equal(el("[data-act=flow]").getAttribute("aria-checked"),String(mode==="scroll"));
      click("view","week");
    }
    assert.equal(state().calendarMode,"week");
    assert.equal(doc.querySelector("[data-act=flow]"),null);
    const next=boot(t,{raw:host.raw});
    next.click("tab","calendar");
    assert.equal(next.doc.querySelectorAll(".grid button").length,7);
    next.click("view","month");
    assert.equal(next.el("[data-act=flow]").getAttribute("aria-checked"),String(mode==="scroll"));
    assert.ok(next.el(mode==="scroll"?".week-scroll.flow":".week-scroll.paged"));
  }
});

// JSDOM does not lay out the WebView. Supply the viewport and the row offsets
// used by the scroll handler, leaving the app to choose the number of weeks.
function calendarViewport(w,initialHeight){
  let height=initialHeight;
  const rowHeight=root=>height/Number(root.dataset.weeks);
  Object.defineProperty(w.HTMLElement.prototype,"clientHeight",{configurable:true,get(){
    return this.classList.contains("week-scroll")?height:0;
  }});
  Object.defineProperty(w.HTMLElement.prototype,"offsetTop",{configurable:true,get(){
    if(!this.classList.contains("week-row"))return 0;
    return Array.prototype.indexOf.call(this.parentElement.children,this)*rowHeight(this.parentElement);
  }});
  return {
    rowHeight,
    resize(h){height=h;w.dispatchEvent(new w.Event("resize"));},
    anchor(root){
      const top=root.scrollTop/rowHeight(root), index=Math.floor(top);
      return {monday:root.children[index].dataset.monday,fraction:top-index};
    }
  };
}

test("Both month layouts adapt task capacity without changing the day sheet or writing on resize", t=>{
  const {click,el,doc,w,calls}=boot(t,{setup(T){
    const s=T.fresh("Studio");
    s.lists[0].tasks=Array.from({length:5},(_,i)=>T.doc("Task "+i,today));
    return s;
  }});
  const {resize}=calendarViewport(w,360);
  click("tab","calendar");
  const sizes=new Map();
  for(const mode of ["paged","flow"]){
    if(mode==="flow")click("flow");
    const root=el(".week-scroll."+mode),writes=calls.writes;
    // The fixture month has five weeks. 450 and 550 both use regular spacing,
    // but they fit different numbers of strips.
    for(const [h,limit] of [[360,1],[450,1],[550,2],[490,2],[780,3],[489,1]]){
      resize(h);
      assert.equal(root.dataset.weeks,"5");
      if(mode==="paged")sizes.set(h,root.dataset.size);
      else assert.equal(root.dataset.size,sizes.get(h));
      assert.equal(doc.querySelectorAll(".is-today .task-strip").length,limit,mode+" at "+h);
      const more=el(".is-today .more-tasks");
      assert.equal(more.textContent,"+"+(5-limit));
      more.click();
      assert.equal(doc.querySelectorAll(".calendar-day .task").length,5);
      click("close");
    }
    assert.equal(calls.writes,writes);
  }
});

test("Four, five and six week months start on the same Monday and show the same tasks in either layout", t=>{
  const months=[["2026-12-01",5,2,0],["2027-02-01",4,3,2],["2027-05-01",6,2,3]];
  const {click,el,T,w}=boot(t,{setup(T){
    const s=T.fresh("Studio");
    for(const [date] of months){
      for(let i=0;i<5;i++)s.lists[0].tasks.push(T.doc("Task "+i,date));
    }
    return s;
  }});
  const {anchor}=calendarViewport(w,660);
  click("tab","calendar");
  for(const [date,weeks,limit,advance] of months){
    for(let i=0;i<advance;i++)click("next");
    const days=Array.from(T.cells(date,false));
    const page=el(".paged");
    assert.equal(page.children.length,weeks);
    assert.equal(page.dataset.weeks,String(weeks));
    assert.ok(page.dataset.size);
    const taskNames=()=>[...el('[data-date="'+date+'"]').querySelectorAll(".task-strip span")].map(b=>b.textContent);
    const tasks=taskNames();
    assert.equal(tasks.length,limit);
    click("flow");
    const flow=el(".flow");
    assert.equal(flow.dataset.size,page.dataset.size);
    assert.equal(flow.dataset.weeks,String(weeks));
    assert.deepEqual(anchor(flow),{monday:days[0],fraction:0});
    assert.deepEqual(taskNames(),tasks);
    assert.equal(el('[data-date="'+date+'"] .more-tasks').textContent,"+"+(5-limit));
    click("flow");
    assert.deepEqual([...el(".paged").querySelectorAll(".date-cell")].map(c=>c.dataset.date),days);
  }
});

test("Choosing an adjacent month date updates the page and keeps the same focus in both modes", t=>{
  const {click,el,doc}=boot(t);
  const day="2027-01-02";
  click("tab","calendar");
  el('[data-date="'+day+'"] .date-number').click();
  assert.match(el("#calMonth").textContent,/2027/);
  assert.equal(el(".is-selected").dataset.date,day);
  assert.equal(doc.querySelectorAll(".is-selected").length,1);
  assert.ok(el('[data-date="2027-01-31"]'));
  click("close");
  click("flow");
  assert.equal(el(".flow .is-selected").dataset.date,day);
  click("view","week");
  assert.equal(el(".grid .active").dataset.key,day);
  click("view","month");
  assert.equal(el(".flow .is-selected").dataset.date,day);
  click("flow");
  assert.equal(el(".paged .is-selected").dataset.date,day);
  click("new");
  assert.equal(el("#due").value,day);
});

test("Both month layouts share date selection, task order, edits and completion in the day sheet", t=>{
  const {click,el,doc,set,list,key,calls}=boot(t,{setup(T){
    const s=T.fresh("Personal");
    const done=T.doc("Finished",tomorrow),urgent=T.doc("Urgent",tomorrow);
    done.task.status=2;
    urgent.task.priority=5;
    s.lists[0].tasks=[done,T.doc("Evening",tomorrow+"T20:00"),T.doc("Normal",tomorrow),
      T.doc("Morning",tomorrow+"T09:00"),urgent,T.doc("Undated")];
    return s;
  }});
  const day='[data-date="'+tomorrow+'"]';
  const names=()=>[...doc.querySelectorAll(".calendar-day .task b")].map(b=>b.textContent);
  click("tab","calendar");
  assert.match(el(day+" .task-strip").textContent,/Urgent/);
  el(day+" .task-strip").click();
  assert.equal(el("#taskTitle").value,"Urgent");
  assert.equal(el("#due").value,tomorrow);
  set("#taskTitle","Important");
  click("saveTask");
  assert.equal(el(".paged .is-selected").dataset.date,tomorrow);
  el(day+" .more-tasks").click();
  assert.deepEqual(names(),["Important","Normal","Morning","Evening","Finished"]);
  el(".calendar-day .fields").scrollTop=49;
  click("toggle",key(4));
  assert.equal(el(".calendar-day .fields").scrollTop,49);
  assert.equal(list().tasks[4].task.status,2);
  assert.equal(doc.querySelectorAll(".calendar-day .done").length,2);
  const after=names();
  assert.deepEqual(after.slice(0,3),["Normal","Morning","Evening"]);
  click("close");
  assert.match(el(day+" .task-strip").textContent,/Normal/);
  assert.equal(doc.querySelectorAll(day+" .task-strip").length,2);
  assert.equal(el(day+" .more-tasks").textContent,"+3");
  click("flow");
  assert.equal(el(".flow .is-selected").dataset.date,tomorrow);
  assert.equal(doc.querySelectorAll(day+" .task-strip").length,2);
  assert.equal(el(day+" .more-tasks").textContent,"+3");
  el(day+" .date-number").click();
  assert.deepEqual(names(),after);
  click("toggle",key(4));
  assert.equal(list().tasks[4].task.status,0);
  click("close");
  click("flow");
  assert.equal(el(".paged .is-selected").dataset.date,tomorrow);
  assert.match(el(day+" .task-strip").textContent,/Important/);
  el(day).click();
  click("new");
  assert.equal(el("#due").value,tomorrow);
  assert.deepEqual(calls.sync,[]);
});

test("The local calendar filter covers strips, +N, day sheets and weeks without changing lists or Agenda", t=>{
  const {click,doc,el,host,state,calls}=boot(t,{setup(T){
    const s=T.fresh("CCF"), l=s.lists[0];
    l.tasks=[0,0,0,2,-1].map((status,i)=>{
      const r=T.doc("Paper "+i,today);
      r.task.status=status;
      return r;
    });
    return s;
  }});
  const lists=state().lists;
  click("tab","calendar");
  assert.equal(el('[data-act=showDone][role=switch]').getAttribute("aria-label"),"Show completed");
  assert.equal(el("[data-act=showDone]").getAttribute("aria-checked"),"true");
  assert.equal(el(".is-today .more-tasks").textContent,"+3");
  assert.equal(calls.writes,0);
  click("showDone");
  assert.equal(state().calendarDone,false);
  assert.equal(el(".is-today .more-tasks").textContent,"+1");
  el(".is-today .more-tasks").click();
  assert.equal(doc.querySelectorAll(".calendar-day .task").length,3);
  assert.equal(doc.querySelector(".calendar-day .done"),null);
  click("close");
  click("flow");
  assert.equal(el(".is-today .more-tasks").textContent,"+1");
  click("view","week");
  assert.equal(el(".grid .active").getAttribute("aria-label"),today+" · 3");
  assert.equal(doc.querySelectorAll(".row").length,3);
  click("tab","agenda");
  click("mode","done");
  assert.equal(doc.querySelectorAll(".row").length,2);
  click("tab","lists");
  click("pick",lists[0].id);
  assert.equal(doc.querySelectorAll(".row").length,5);
  assert.deepEqual(state().lists,lists);
  assert.deepEqual(calls.sync,[]);
  const next=boot(t,{raw:host.raw});
  next.click("tab","calendar");
  assert.equal(next.el("[data-act=showDone]").getAttribute("aria-checked"),"false");
  next.click("showDone");
  assert.equal(next.el(".grid .active").getAttribute("aria-label"),today+" · 5");
  assert.equal(next.doc.querySelectorAll(".row.done").length,2);
  next.click("view","month");
  assert.ok(next.el(".week-scroll.flow"));
  assert.equal(next.el(".is-today .more-tasks").textContent,"+3");
});

test("Calendar switches support directional swipes, cancelled drags, keyboard activation and failed writes", t=>{
  const {w,doc,el,click,state,calls,host}=boot(t,{language:"zh-CN"});
  const button=act=>el('[data-act="'+act+'"]');
  const swipe=(act,end,cancel=false)=>{
    const target=button(act);
    const fire=(node,type,x)=>node.dispatchEvent(new w.MouseEvent(type,
      {bubbles:true,cancelable:true,clientX:x,detail:1}));
    fire(target,"pointerdown",40);
    fire(target,"pointermove",end);
    assert.equal(target.dataset.preview,String(end>40));
    fire(target,cancel?"pointercancel":"pointerup",end);
    assert.equal(target.dataset.preview,undefined);
    if(!cancel)fire(button(act),"click",end);
  };
  const {anchor}=calendarViewport(w,600);
  click("tab","calendar");
  assert.equal(button("flow").getAttribute("aria-label"),"连续滚动");
  assert.equal(button("showDone").getAttribute("aria-label"),"显示已完成");
  const initial=calls.writes;
  swipe("flow",60,true);
  swipe("flow",20);
  assert.equal(calls.writes,initial);
  swipe("flow",60);
  assert.equal(calls.writes,initial+1);
  assert.equal(state().calendarMode,"scroll");
  const root=el(".week-scroll");
  root.scrollTop+=64;
  const saved=anchor(root);
  swipe("showDone",20);
  assert.equal(state().calendarDone,false);
  assert.deepEqual(anchor(el(".week-scroll")),saved);
  swipe("showDone",20);
  assert.equal(calls.writes,initial+2);
  button("showDone").focus();
  click("showDone");
  assert.equal(doc.activeElement,button("showDone"));
  assert.equal(state().calendarDone,true);
  host.writable=false;
  const snapshot=host.raw;
  swipe("showDone",20);
  swipe("flow",20);
  assert.equal(host.raw,snapshot);
  assert.equal(button("showDone").getAttribute("aria-checked"),"true");
  assert.equal(button("flow").getAttribute("aria-checked"),"true");
  assert.match(el("#toast").textContent,/保存失败/);
});

test("Horizontal swipes change month pages but leave continuous weeks to native scrolling", t=>{
  const {click,el,w,doc}=boot(t);
  function swipe(x,y){
    const cell=el(".date-number");
    for(const [name,point] of [["touchstart",{clientX:160,clientY:180}],["touchend",{clientX:160+x,clientY:180+y}]]){
      const event=new w.Event(name,{bubbles:true,cancelable:true});
      event.touches=name==="touchstart"?[point]:[];
      event.changedTouches=[point];
      cell.dispatchEvent(event);
      if(name==="touchend")return event.defaultPrevented;
    }
  }
  click("tab","calendar");
  assert.equal(swipe(-100,4),true,"a handled swipe must suppress the following tap");
  assert.equal(el(".paged .is-selected").dataset.date,"2027-01-01");
  assert.equal(swipe(90,-6),true);
  assert.equal(el(".paged .is-selected").dataset.date,"2026-12-01");
  assert.equal(swipe(-3,-110),false);
  assert.equal(swipe(4,3),false,"an ordinary tap still reaches a task");
  assert.equal(el(".paged .is-selected").dataset.date,"2026-12-01");
  click("flow");
  const before=el(".flow");
  assert.equal(swipe(-100,4),false);
  assert.equal(el(".flow"),before);
  assert.equal(el(".flow .is-selected").dataset.date,"2026-12-01");
  assert.equal(doc.querySelector(".calendar-day"),null);
});

test("Scroll mode persists locally, date strips respect ranges and editing does not lose the week", t => {
  const {click,el,doc,set,list,state,host,calls}=boot(t,{setup(T){
    const s=T.fresh("Home"), work=T.list("Studio");
    const r=T.doc('Two days <i id="injected">', "2026-12-18");
    r.task.startDate=today;
    const late=T.doc("Late train","2026-12-18T00:00");
    late.task.startDate=tomorrow+"T21:30";
    late.task.priority=5;
    const hidden=T.doc("Discarded",tomorrow);
    hidden.deleted=true;
    s.lists[0].tasks.push(r,T.doc("No date"),hidden);
    work.tasks.push(late);
    s.lists.push(work);
    return s;
  }});
  click("tab","calendar");
  click("flow");
  assert.equal(state().calendarMode,"scroll");
  assert.equal(state().continuous,true);
  assert.ok(el('[data-act="view"][aria-pressed=true][data-key="month"]'));
  assert.ok(el('[data-act="flow"][role="switch"][aria-checked=true]'));
  const day=d=>'[data-date="'+d+'"]';
  assert.equal(doc.querySelectorAll(day(today)+' .task-strip').length,1);
  assert.equal(doc.querySelectorAll(day(tomorrow)+' .task-strip').length,2);
  assert.equal(doc.querySelectorAll(day("2026-12-18")+' .task-strip').length,0);
  assert.equal(doc.querySelectorAll('.task-strip').length,3);
  assert.equal(doc.querySelector("#injected"),null);
  const chip=el(day(tomorrow)+' .task-strip.p5');
  assert.equal(chip.querySelector("time").textContent,"21:30");
  assert.match(chip.getAttribute("aria-label"),/Late train.*Studio/);
  const s=el(".week-scroll");
  s.scrollTop+=71;
  const originalOffset=s.scrollTop;
  chip.click();
  assert.equal(el("#taskTitle").value,"Late train");
  set("#taskTitle","Express train");
  click("saveTask");
  assert.equal(el(".week-scroll").scrollTop,originalOffset);
  assert.match(el(day(tomorrow)+' .p5').textContent,/Express train/);
  assert.equal(state().lists[1].tasks[0].task.title,"Express train");
  assert.equal(list().tasks[0].task.dueDate,"2026-12-18");
  assert.deepEqual(calls.sync,[]);
  const reload=boot(t,{raw:host.raw});
  reload.click("tab","calendar");
  assert.ok(reload.el(".week-scroll.flow"));
  reload.click("view","week");
  assert.equal(reload.doc.querySelectorAll(".grid button").length,7);
  reload.click("view","month");
  assert.ok(reload.el(".week-scroll.flow"));
  reload.click("flow");
  assert.equal(reload.state().calendarMode,"month");
  assert.equal(reload.state().continuous,false);
  assert.equal(reload.doc.querySelector(".week-scroll.flow"),null);
  assert.equal(reload.doc.querySelectorAll(".week-scroll.paged .date-cell").length,35);
  const reopened=boot(t,{raw:reload.host.raw});
  reopened.click("tab","calendar");
  assert.ok(reopened.el(".week-scroll.paged"));
  assert.equal(reopened.el("[data-act=flow]").getAttribute("aria-checked"),"false");
});

test("Midnight endings, multi-day times and rescheduling agree across the calendar and day sheet", t=>{
  const {click,set,el,doc}=boot(t);
  click("tab","calendar");
  click("flow");
  click("new");
  set("#taskTitle","Night train");
  set("#start","2026-12-31");
  set("#startTime","21:30");
  set("#due","2027-01-01");
  set("#dueTime","00:00");
  click("saveTask");
  assert.equal(el(".is-selected").dataset.date,"2026-12-31");
  assert.equal(el(".is-selected time").textContent,"21:30");
  click("openDay","2026-12-31");
  assert.match(el(".calendar-day .task").textContent,/21:30/);
  el(".calendar-day .task").click();
  set("#start","2027-01-18");
  set("#due","2027-01-20");
  set("#dueTime","05:45");
  click("saveTask");
  assert.equal(el(".is-selected").dataset.date,"2027-01-20");
  assert.equal(el(".is-selected time").textContent,"05:45");
  assert.equal(doc.querySelector('[data-date="2027-01-19"] time'),null);
  click("openDay","2027-01-19");
  assert.doesNotMatch(el(".calendar-day .task").textContent,/21:30|05:45/);
  click("close");
  click("view","week");
  click("day","2027-01-18");
  assert.match(el(".task").textContent,/21:30/);
});

test("Busy day shows +N and opens a complete task list with a date-aware add button", t=>{
  const {click,el,doc,set,key,list,w}=boot(t,{language:"zh-CN",setup(T){
    const s=T.fresh("日程");
    const tasks=Array.from({length:6},(_,i)=>T.doc("任务 "+i,tomorrow));
    tasks[0].task.status=2;
    s.lists[0].tasks=tasks;
    return s;
  }});
  click("tab","calendar");
  click("flow");
  const cell='[data-date="'+tomorrow+'"]';
  assert.equal(doc.querySelectorAll(cell+" .task-strip").length,2);
  assert.doesNotMatch(el(cell).textContent,/任务 0/);
  assert.equal(el(cell+" .more-tasks").textContent,"+4");
  el(cell+" .more-tasks").click();
  assert.equal(doc.querySelectorAll(".calendar-day .row").length,6);
  assert.equal(doc.querySelectorAll(".calendar-day .done").length,1);
  assert.match(el("#title").textContent,/17/);
  click("toggle",key(1));
  assert.equal(list().tasks[1].task.status,2);
  assert.equal(doc.querySelectorAll(".calendar-day .done").length,2);
  click("new");
  assert.equal(el("#due").value,tomorrow);
  set("#taskTitle","新任务");
  click("saveTask");
  assert.equal(el(cell+" .more-tasks").textContent,"+5");
  click("openDay","2026-12-19");
  assert.match(el("#sheet").textContent,/还没有安排/);
  assert.equal(w.goBack(),true);
  click("new");
  assert.equal(el("#due").value,"2026-12-19");
  assert.equal(list().tasks.length,7);
});

test("Continuous weeks rebase in both directions, keeping Monday alignment, user offset and a bounded DOM", t=>{
  const {w,doc,T,click,el,calls}=boot(t);
  const {rowHeight,anchor}=calendarViewport(w,600);
  click("tab","calendar");
  click("flow");
  const root=el(".week-scroll");
  const writes=calls.writes, count=root.children.length;
  assert.equal(count,33);
  assert.equal(anchor(root).monday,T.cells(today,false)[0]);
  const start=root.firstElementChild.dataset.monday;
  function move(row){
    const monday=root.children[row].dataset.monday, h=rowHeight(root);
    root.scrollTop=row*h+57;
    root.dispatchEvent(new w.Event("scroll"));
    assert.equal(root.children.length,count);
    assert.equal(anchor(root).monday,monday);
    assert.equal(root.scrollTop%h,57);
    root.dispatchEvent(new w.Event("scrollend"));
    assert.equal(anchor(root).monday,monday);
    assert.ok(Math.abs(anchor(root).fraction-57/h)*rowHeight(root)<=1);
    const days=[...root.querySelectorAll("[data-date]")].map(c=>c.dataset.date);
    assert.equal(days.length,count*7);
    assert.ok(days.every((d,i)=>i===0||d===T.add(days[i-1],1)));
    assert.equal(new w.Date(days[0]+"T12:00:00").getDay(),1);
    assert.equal(doc.querySelectorAll(".date-cell.is-selected").length,1);
  }
  move(13);
  assert.notEqual(el(".is-selected").dataset.date,today);
  move(count-5);
  assert.notEqual(root.firstElementChild.dataset.monday,start);
  assert.match(el("#calMonth").textContent,/2027/);
  move(1);
  assert.equal(root.firstElementChild.dataset.monday,start);
  assert.match(el("#calMonth").textContent,/2026/);
  assert.equal(calls.writes,writes);
  click("today");
  assert.equal(el(".is-today.is-selected").dataset.date,today);
  click("next");
  assert.equal(el(".is-selected").dataset.date,"2027-01-01");
  click("prev");
  assert.equal(el(".is-selected").dataset.date,"2026-12-01");
});

test("Continuous month changes and rotation preserve the first visible week and partial offset", t=>{
  const {w,T,click,el,calls}=boot(t);
  const {rowHeight,anchor,resize}=calendarViewport(w,600);
  click("tab","calendar");
  click("flow");
  const root=el(".flow"),writes=calls.writes;
  function check(monday,weeks){
    assert.equal(root.dataset.weeks,String(weeks));
    const pos=anchor(root);
    assert.equal(pos.monday,monday);
    assert.ok(Math.abs(pos.fraction-.25)*rowHeight(root)<=1);
  }
  for(const [month,weeks] of [["2027-02-01",4],["2027-05-01",6],["2027-01-01",5]]){
    const monday=T.cells(month,false)[0],before=root.dataset.weeks;
    const index=[...root.children].findIndex(row=>row.dataset.monday===monday);
    assert.ok(index>=0);
    root.scrollTop=(index+.25)*rowHeight(root);
    root.dispatchEvent(new w.Event("scroll"));
    assert.equal(root.dataset.weeks,before,"row height must stay stable during the swipe");
    root.dispatchEvent(new w.Event("scrollend"));
    check(monday,weeks);
    resize(720);
    check(monday,weeks);
    resize(600);
    check(monday,weeks);
  }
  assert.equal(calls.writes,writes);
});

test("Calendar preference changes roll back if the device rejects a write", t=>{
  const {host,click,el,doc}=boot(t);
  click("tab","calendar");
  const old=host.raw;
  host.writable=false;
  click("flow");
  assert.equal(host.raw,old);
  assert.ok(el(".week-scroll.paged"));
  assert.equal(doc.querySelector(".week-scroll.flow"),null);
  assert.equal(el("[data-act=flow]").getAttribute("aria-checked"),"false");
  assert.equal(el(".cal-tabs [aria-pressed=true]").dataset.key,"month");
  assert.match(el("#toast").textContent,/Save failed/);
  host.writable=true;
  click("flow");
  const enabled=host.raw;
  host.writable=false;
  click("flow");
  click("view","week");
  assert.equal(host.raw,enabled);
  assert.ok(el(".week-scroll.flow"));
  assert.equal(el("[data-act=flow]").getAttribute("aria-checked"),"true");
  assert.equal(el(".cal-tabs [aria-pressed=true]").dataset.key,"month");
});

test("All-day ranges round-trip between an inclusive editor and exclusive WebDAV end dates", t => {
  const { T, click, key, list, set, el } = boot(t);
  click("new");
  set("#taskTitle", "Two days");
  set("#start", today);
  set("#due", tomorrow);
  click("saveTask");
  const row = list().tasks[0];
  assert.equal(row.task.dueDate, "2026-12-18");
  assert.equal(T.scheduled(row, today), true);
  assert.equal(T.scheduled(row, tomorrow), true);
  assert.equal(T.scheduled(row, "2026-12-18"), false);
  click("edit", key(0));
  assert.equal(el("#due").value, tomorrow);
  click("saveTask");
  assert.deepEqual(list().tasks[0].task, row.task);
  click("tab", "calendar");
  assert.match(el('[data-date="'+tomorrow+'"] .task-strip').textContent,/Two days/);
  el('[data-date="'+tomorrow+'"] .date-number').click();
  assert.match(el(".calendar-day").textContent, /Two days/);
  click("close");
  el('[data-date="2026-12-18"]').click();
  assert.doesNotMatch(el(".calendar-day").textContent, /Two days/);
  click("close");
  const midnight = T.doc("Late train", tomorrow + "T00:00");
  midnight.task.startDate = today + "T21:30";
  assert.ok(T.scheduled(midnight, today) && !T.scheduled(midnight, tomorrow));
  midnight.task.dueDate = tomorrow + "T00:01";
  assert.ok(T.scheduled(midnight, tomorrow));
});

test("Editing only the title preserves imported fields and sync metadata", t => {
  const { click, key, list, set, el } = boot(t, { setup(T) {
    const s = T.fresh("Inbox"), r = T.doc("Plan", tomorrow);
    r.task.startDate = today;
    r.task.tags = ["one, two", "a，b"];
    r.task.repeatFlag = "RRULE:FREQ=WEEKLY";
    r.task.timeZone = "Europe/Berlin";
    delete r.task.items;
    r._davBase = "previous";
    s.lists[0].tasks.push(r);
    return s;
  } });
  const imported = list().tasks[0];
  click("edit", key(0));
  assert.equal(el("#due").value, today);
  set("#taskTitle", "Revised");
  click("saveTask");
  assert.equal(list().tasks[0]._davBase, imported._davBase);
  assert.deepEqual(list().tasks[0].task, { ...imported.task, title: "Revised" });
});

test("Unordered, orphaned and cyclic rows never hide tasks or loop during traversal", t => {
  const { T } = boot(t);
  const parent = T.doc("Top"), child = T.doc("Middle", "", parent.uid);
  const leaf = T.doc("Bottom", "", child.uid), other = T.doc("Unattached", "", T.uid());
  const rows = [leaf, child, parent, other];
  assert.deepEqual(Array.from(T.tree(rows), ([r, depth]) => [r.task.title, depth]),
    [["Top", 0], ["Middle", 1], ["Bottom", 2], ["Unattached", 0]]);
  parent.parentUid = leaf.uid;
  assert.equal(new Set(T.tree(rows).map(([r]) => r.uid)).size, rows.length);
  assert.equal(T.family(rows, parent.uid).size, 3);
});

test("Validate timed ranges and reminders before requesting permission", t => {
  const { click, el, set, list, calls, w } = boot(t);
  click("new");
  set("#taskTitle", "Test alarm");
  el("#remind").click();
  click("saveTask");
  assert.equal(calls.notifications, 0);
  assert.match(el("#toast").textContent, /future/);
  set("#dueTime", "15:00");
  set("#start", today);
  click("saveTask");
  assert.equal(list().tasks.length, 0);
  set("#startTime", "16:00");
  click("saveTask");
  assert.equal(list().tasks.length, 0);
  set("#startTime", "14:50");
  click("saveTask");
  const r = list().tasks[0];
  assert.equal(r.task.startDate, today + "T14:50");
  assert.equal(r.task.dueDate, today + "T15:00");
  assert.equal(r.task.isAllDay, false);
  assert.ok(r.remind);
  assert.equal(calls.notifications, 1);
  w.onNotification(false);
  assert.match(el("#toast").textContent, /notifications/);
});

test("Undated, overdue, today and future tasks remain distinct across midnight", t => {
  const { click, el, nextDay } = boot(t, { setup(T) {
    const s = T.fresh("Work");
    s.lists[0].tasks.push(T.doc("Overdue task", "2026-12-15"), T.doc("Today task", today),
      T.doc("Later task"), T.doc("Tomorrow task", tomorrow));
    return s;
  } });
  assert.match(el("#page").textContent, /Overdue task.*Today task/);
  assert.doesNotMatch(el("#page").textContent, /Tomorrow task|Later task/);
  click("mode", "later");
  assert.equal(el("article b").textContent, "Later task");
  click("mode", "next");
  assert.equal(el("article b").textContent, "Tomorrow task");
  click("mode", "open");
  nextDay();
  assert.match(el("#page").textContent, /Tomorrow task/);
});

test("Sync is explicit, scoped to one list and locked until native completion", t => {
  const { click, list, calls, el, w, host, state, T } = boot(t);
  click("tab", "lists");
  const id = list().id;
  assert.deepEqual(calls.sync, []);
  click("sync", id);
  click("close");
  assert.equal(w.goBack(), true);
  assert.equal(el("#sheet").hidden, false);
  assert.deepEqual(calls.sync, [id]);
  w.onSync("DAV_HTTP_401");
  assert.ok(el("#sheet").hidden);
  assert.match(el("#toast").textContent, /app password/);
  click("sync", id);
  const s = state();
  s.lists[0].tasks.push(T.doc("Fetched", today));
  host.raw = JSON.stringify(s);
  w.onSync("OK");
  assert.match(el("#toast").textContent, /Sync complete/);
  click("pick", id);
  assert.equal(el("article b").textContent, "Fetched");
  click("sync", id);
  w.onSync("CANCEL");
  assert.equal(list().tasks.length, 1);
  assert.deepEqual(calls.sync, [id, id, id]);
});

test("CalDAV and WebDAV are per-list choices, with legacy logins still using WebDAV", t => {
  const { click, state, calls, doc, el, w } = boot(t, { setup(T) {
    const s=T.fresh("Personal"), old=T.list("Shared files"), cal=T.list("Task calendar");
    old._davAccount="old-binding";
    cal._davAccount="new-binding";
    cal._davKind="caldav";
    s.lists.push(old,cal);
    return s;
  } });
  const [local,old,cal]=state().lists;
  click("tab","lists");
  const cards=[...doc.querySelectorAll(".listCard")];
  assert.match(cards[0].textContent,/On device.*Connect/);
  assert.match(cards[1].textContent,/WebDAV.*Sync/);
  assert.match(cards[2].textContent,/CalDAV.*Sync/);
  assert.doesNotMatch(el("#page").textContent,/old-binding|new-binding/);
  assert.deepEqual(calls.sync,[]);
  click("sync",local.id);
  assert.match(el("#sheet").textContent,/WebDAV or CalDAV/);
  w.onSync("CANCEL");
  assert.equal(state().lists[0]._davKind,undefined);
  click("sync",old.id);
  assert.match(el("#sheet").textContent,/WebDAV/);
  w.onSync("CANCEL");
  click("pick",cal.id);
  assert.equal(el(".source").textContent,"CalDAV");
  click("sync",cal.id);
  assert.match(el("#sheet").textContent,/CalDAV/);
  w.syncStarted();
  w.onSync("CAL_TASK");
  assert.match(el("#toast").textContent,/Unsupported CalDAV/);
  assert.deepEqual(calls.sync,[local.id,old.id,cal.id]);
  assert.equal(calls.writes,0);
});

test("A first CalDAV sync updates the Chinese list label and keeps login prompts native", t => {
  const { click, state, calls, host, doc, el, w } = boot(t, { language:"zh-CN" });
  click("tab","lists");
  const original=state(),id=original.lists[0].id;
  click("sync",id);
  assert.match(el("#sheet").textContent,/请选择|选择 WebDAV 或 CalDAV/);
  assert.equal(doc.querySelector("input[type=password], input[type=url]"),null);
  assert.deepEqual(calls.sync,[id]);
  w.onSync("DAV_HTTP_405");
  assert.match(el("#toast").textContent,/VTODO/);
  assert.deepEqual(state(),original);
  click("sync",id);
  const bound=state();
  Object.assign(bound.lists[0],{_davAccount:"binding",_davKind:"caldav"});
  host.raw=JSON.stringify(bound);
  w.onSync("OK");
  assert.match(el(".pick").textContent,/CalDAV/);
  assert.equal(el(".listCard [data-act=sync]").textContent,"同步");
  click("settings");
  assert.match(el("#sheet").textContent,/WebDAV.*VTODO.*CalDAV/);
  click("close");
  click("sync",id);
  w.onSync("UNKNOWN_private_detail");
  assert.doesNotMatch(el("#toast").textContent,/private_detail/);
});

test("Edits preserve CalDAV identity, checklist extensions and undated timed tasks", t => {
  const { click, list, key, set, el } = boot(t, { setup(T) {
    const s=T.fresh("Calendar"),task=T.doc("Imported");
    Object.assign(s.lists[0],{_davAccount:"binding",_davKind:"caldav"});
    Object.assign(task,{_calUid:"calendar-id@example.invalid",_calResource:"entry.ics",_davBase:"version",_davEtag:'"tag"',remind:false});
    task.task.isAllDay=false;
    task.task.items=[{id:T.uid(),title:"Part",status:0,sortOrder:9,timeZone:"Etc/UTC"}];
    s.lists[0].tasks.push(task);
    return s;
  } });
  const expected=list();
  click("tab","lists");
  click("pick",expected.id);
  click("edit",key(0));
  set("#taskTitle","Revised");
  el(".item input[type=checkbox]").click();
  click("saveTask");
  expected.tasks[0].task.title="Revised";
  expected.tasks[0].task.items[0].status=1;
  assert.deepEqual(list(),expected);
});

test("CalDAV conflicts show the source, block sync and require an explicit next sync", t => {
  const { click, calls, list, el, w } = boot(t, { setup(T){
    const s=T.fresh("Team"),r=T.doc("Phone",today);
    Object.assign(s.lists[0],{_davKind:"caldav",_davAccount:"binding"});
    r._davRemote={...r,task:{...r.task,title:"Calendar title"}};
    s.lists[0].tasks.push(r);
    return s;
  } });
  click("tab","lists");
  click("sync",list().id);
  assert.match(el("#sheet").textContent,/CalDAV · Team.*Phone.*Calendar title/s);
  click("remote");
  assert.equal(list().tasks[0].task.title,"Calendar title");
  assert.equal(list()._davKind,"caldav");
  assert.deepEqual(calls.sync,[]);
  click("sync",list().id);
  w.onSync("OK");
  assert.deepEqual(calls.sync,[list().id]);
});

test("Dida365 login stays native, binds one list and displays an escaped project name", t=>{
  const {click,el,doc,host,calls,state,w,T}=boot(t,{setup(T){
    const s=T.fresh("Personal");
    s.lists.push(T.list("Work"));
    return s;
  }});
  const original=state(),id=original.lists[1].id;
  click("tab","lists");
  click("sync",id);
  assert.match(el("#sheet").textContent,/Dida365.*WebDAV.*CalDAV/);
  assert.equal(doc.querySelector("input[type=password], input[type=url]"),null);
  assert.deepEqual(calls.sync,[id]);
  w.onSync("CANCEL");
  assert.deepEqual(state(),original);
  click("sync",id);
  w.syncStarted();
  const after=state(), l=after.lists[1];
  const name='Review <i id="unsafe">list</i>';
  Object.assign(l,{_davKind:"dida",_didaProject:"projectid",_didaName:name,_davAccount:"device-binding"});
  l.tasks.push({...T.doc("Fetched",today),_didaId:"opaqueTaskId"});
  host.raw=JSON.stringify(after);
  w.onSync("OK");
  assert.equal(doc.querySelector("#unsafe"),null);
  assert.ok(el("#page").textContent.includes(name));
  assert.doesNotMatch(el("#page").textContent,/device-binding|projectid|opaqueTaskId/);
  click("pick",id);
  assert.equal(el(".source").textContent,"Dida365 · "+name);
  assert.equal(doc.querySelector("#unsafe"),null);
  click("sync",id);
  assert.equal(doc.querySelector("#unsafe"),null);
  w.onSync("DAV_SAVE");
  assert.match(el("#toast").textContent,/save changes/);
  assert.deepEqual(state().lists[0],original.lists[0]);
  assert.equal(calls.writes,0);
  click("settings");
  assert.match(el("#sheet").textContent,/unaffiliated with Dida365/);
});

test("A partially applied sync rereads checkpoints and an uncertain create requires explicit review", t=>{
  const {click,el,list,host,calls,state,w,T}=boot(t,{language:"zh-CN"});
  const id=list().id;
  click("tab","lists");
  click("sync",id);
  w.syncStarted();
  const saved=state(), l=saved.lists[0], known=T.doc("已确认"), unknown=T.doc("待核对");
  Object.assign(l,{_davKind:"dida",_davAccount:"binding",_didaProject:"inbox",_didaName:"Inbox"});
  known._didaId="persistent";
  Object.assign(unknown,{_didaUncertain:true,_davRemote:null});
  l.tasks.push(known,unknown);
  host.raw=JSON.stringify(saved);
  w.onSync("DIDA_UNCERTAIN");
  assert.match(el(".listCard").textContent,/滴答清单 · 收集箱/);
  assert.match(el("#toast").textContent,/暂停重试/);
  click("sync",id);
  assert.match(el("#sheet").textContent,/创建结果未知/);
  assert.doesNotMatch(el("#sheet").textContent,/已删除/);
  click("local");
  click("remote");
  assert.deepEqual(calls.resolve,[]);
  el("#checkedDida").click();
  click("remote");
  assert.deepEqual(calls.resolve,[[id,unknown.uid,false]]);
  assert.deepEqual(list().tasks,[copy(known)]);
  assert.deepEqual(calls.sync,[id]);
  click("settings");
  assert.match(el("#sheet").textContent,/无隶属或合作关系/);
});

test("Dida365 resolves missing children first and needs permission to promote independent subtasks", t=>{
  const {click,el,list,calls}=boot(t,{setup(T){
    const s=T.fresh("Phone"),l=s.lists[0],p=T.doc("Parent"),c=T.doc("Child","",p.uid);
    Object.assign(l,{_davKind:"dida",_davAccount:"binding",_didaProject:"inbox"});
    p._davRemote=null;
    c._davRemote=null;
    c._didaMoved=true;
    l.tasks.push(p,c,T.doc("Local child","",p.uid));
    return s;
  }});
  const {id,tasks:[p,c]}=list();
  click("tab","lists");
  click("sync",id);
  assert.match(el("#sheet").textContent,/Dida365 · Inbox.*Child.*moved.*copy/s);
  click("remote");
  assert.match(el("#sheet").textContent,/Parent.*top-level/s);
  click("remote");
  assert.deepEqual(calls.resolve,[[id,c.uid,false]]);
  el("#promoteDida").click();
  click("remote");
  assert.deepEqual(calls.resolve,[[id,c.uid,false],[id,p.uid,false]]);
  assert.equal(list().tasks[0].task.title,"Local child");
  assert.equal(list().tasks[0].parentUid,undefined);
  assert.deepEqual(calls.sync,[]);
});

test("Dida365 recurring status remains read-only while other task metadata survives edits", t=>{
  const {click,set,key,list,el,calls}=boot(t,{setup(T){
    const s=T.fresh("Work"),l=s.lists[0],r=T.doc("Review",today);
    Object.assign(l,{_davKind:"dida",_davAccount:"binding",_didaProject:"work"});
    Object.assign(r,{_didaId:"server-id",_davBase:"v1",remind:false});
    r.task.repeatFlag="RRULE:FREQ=DAILY";
    l.tasks.push(r,T.doc("Send",today));
    return s;
  }});
  const expected=list();
  click("toggle",key(0));
  assert.match(el("#toast").textContent,/repeating tasks in Dida365/);
  assert.deepEqual(list(),expected);
  click("toggle",key(1));
  expected.tasks[1].task.status=2;
  click("edit",key(0));
  assert.match(el("#sheet").textContent,/repeating tasks in Dida365/);
  set("#taskTitle","Review notes");
  expected.tasks[0].task.title="Review notes";
  click("saveTask");
  assert.deepEqual(list(),expected);
  assert.deepEqual(calls.sync,[]);
});

test("Retrying an uncertain Dida365 creation is explicit, resets on cancel and never prompts for another list", t=>{
  const {click,el,key,list,host,calls,w}=boot(t,{setup(T){
    const s=T.fresh("My list"),other=T.list("DAV"),l=s.lists[0],r=T.doc("First",today);
    Object.assign(l,{_davKind:"dida",_davAccount:"binding",_didaProject:"inbox"});
    Object.assign(r,{_didaUncertain:true,_davRemote:null});
    l.tasks.push(r,T.doc("Subtask",today,r.uid));
    other.tasks.push({...T.doc("Different"),_davRemote:null});
    s.lists.push(other);
    return s;
  }});
  const id=list().id;
  click("edit",key(0));
  el("#checkedDida").click();
  assert.ok(el("[data-act=remote]").disabled,"promoting a subtask requires a separate choice");
  assert.equal(w.goBack(),true);
  click("tab","lists");
  click("sync",id);
  assert.equal(el("#checkedDida").checked,false);
  el("#checkedDida").click();
  host.accept=false;
  click("local");
  assert.ok(el("#checkedDida").checked);
  assert.equal(list().tasks[0]._didaUncertain,true);
  host.accept=true;
  click("local");
  assert.equal(list().tasks[0]._didaUncertain,undefined);
  assert.equal(list().tasks[1].parentUid,list().tasks[0].uid);
  assert.deepEqual(calls.sync,[]);
  click("pick",id);
  click("sync",id);
  w.onSync("OK");
  assert.equal(el("#toast").textContent,"Sync complete");
  assert.equal(el(".source").textContent,"Dida365 · Inbox");
  assert.deepEqual(calls.sync,[id]);
});

test("Dida365 errors stay localized and never echo native exception strings", t=>{
  const {click,el,list,w}=boot(t);
  click("tab","lists");
  for(const [code,message] of Object.entries({
    DIDA_TOKEN:/token/, DIDA_ACCOUNT:/original Dida365 account/, DIDA_DUPLICATE:/already linked/,
    DIDA_PROJECT:/list unavailable/, DIDA_REPEAT:/repeating tasks/, DIDA_HISTORY:/history/,
    DIDA_MOVED:/moved out/, DIDA_UNCERTAIN:/not confirmed/, DIDA_TOKEN_private:/Sync failed/,
  })){
    click("sync",list().id);
    w.onSync(code);
    assert.match(el("#toast").textContent,message);
    assert.doesNotMatch(el("#toast").textContent,/private|DIDA_/);
  }
});

test("Review both sides, reject an unsafe choice, resolve and sync explicitly", t => {
  const { click, calls, el, w, host, state, list, T } = boot(t);
  click("tab", "lists");
  const id = list().id;
  click("sync", id);
  const s = state(), first = T.doc("Phone", today), second = T.doc("Keep me");
  first._davRemote = { ...copy(first), task: { ...first.task, title: "Remote" } };
  second._davRemote = null;
  s.lists[0].tasks.push(first, second);
  host.raw = JSON.stringify(s);
  w.onSync("OK");
  assert.match(el("#toast").textContent, /conflicts/);
  click("sync", id);
  assert.equal(calls.sync.length, 1);
  assert.match(el("#sheet").textContent, /Phone.*Remote/s);
  host.accept = false;
  click("remote");
  assert.ok("_davRemote" in list().tasks[0]);
  host.accept = true;
  click("remote");
  assert.match(el("#sheet").textContent, /Keep me.*Deleted/s);
  click("local");
  assert.deepEqual(calls.resolve, [[id, first.uid, false], [id, first.uid, false], [id, second.uid, true]]);
  assert.deepEqual(list().tasks.map(r => r.task.title), ["Remote", "Keep me"]);
  assert.ok(list().tasks.every(r => !("_davRemote" in r)));
  assert.ok(el("#sheet").hidden);
  assert.equal(calls.sync.length, 1);
  click("sync", id);
  assert.equal(calls.sync.length, 2);
  w.onSync("OK");
});

test("A conflicted descendant blocks the entire deletion", t => {
  const { click, key, list, el } = boot(t, { setup(T) {
    const s = T.fresh("Shared"), p = T.doc("Parent", today), c = T.doc("Child", today, p.uid);
    c._davRemote = null;
    s.lists[0].tasks.push(p, c);
    return s;
  } });
  click("edit", key(0));
  click("delete");
  click("remove");
  assert.match(el("#toast").textContent, /conflicts/);
  assert.ok(list().tasks.every(r => !r.deleted));
});

test("Markup stays text in attributes, notes, checklist, search and conflict details", t => {
  const text = 'quotes " & </textarea><i id="markup">sample</i>';
  const { doc, el, set, click, key, list, calls } = boot(t, { setup(T) {
    const s = T.fresh(text), a = T.doc(text, today), b = T.doc("Review first", today);
    a.task.content = text;
    a.task.tags = [text];
    a.task.items = [{ id: text, title: text, status: 1 }];
    b._davRemote = { ...copy(b), task: { ...b.task, title: text, content: text } };
    s.lists[0].tasks.push(a, b);
    return s;
  } });
  assert.equal(el("article b").textContent, text);
  assert.equal(doc.querySelector("#markup"), null);
  click("edit", key(0));
  assert.equal(el("#taskTitle").value, text);
  assert.equal(el("#content").value, text);
  assert.equal(el(".item input[type=text]").value, text);
  assert.equal(el(".item").dataset.id, text);
  assert.equal(doc.querySelector("#markup"), null);
  click("saveTask");
  assert.equal(list().tasks[0].task.content, text);
  click("search");
  set("#query", text);
  assert.equal(el("#results b").textContent, text);
  assert.equal(doc.querySelector("#markup"), null);
  click("leaveSearch");
  click("toggle", key(1));
  assert.match(el("#sheet").textContent, /sample/);
  assert.equal(doc.querySelector("#markup"), null);
  assert.equal(calls.resolve.length, 0);
});

test("Malformed priority data cannot create elements in the agenda or calendar", t => {
  const { click, doc } = boot(t, { setup(T) {
    const s = T.fresh("Corrupt import"), r = T.doc("Review", today);
    r.task.priority = '5"><i id="marker"></i><i class="';
    s.lists[0].tasks.push(r);
    return s;
  } });
  assert.equal(doc.querySelector("#marker"), null);
  click("tab", "calendar");
  assert.equal(doc.querySelector("#marker"), null);
  click("flow");
  assert.equal(doc.querySelector("#marker"), null);
  click("view","week");
  assert.equal(doc.querySelector("#marker"), null);
});
