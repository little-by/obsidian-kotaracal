// Run in the combined project after tests/dav.ps1. No device, live account or network.
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { syncDav } from "../../src/dav-sync.ts";
import { DidaApi } from "../../src/api.ts";
import "../app/src/main/assets/tasks.js";

const root=fileURLToPath(new URL("../build",import.meta.url));
const java=process.env.JAVA_HOME?join(process.env.JAVA_HOME,"bin","java"):"java";
const cls=join(root,"dav-tests")+delimiter+(process.argv[2]||join(root,"android-json-test.jar"));
const a="68de11b0-dc30-4671-8616-74dd5c99bdce", b="283bf92f-dab3-4201-b99c-613bdd7394c2";
for (const kind of ["webdav","caldav"]) {
  const project={id:"dav:check",kind,name:"Work",enabled:true}, entries=[];
  const url="https://dav.example.test/work/";
  let version=0, files={}, mobile=Tasks.list("Mobile");
  const parent=Tasks.doc("演示父任务","2027-05-11");
  const child=Tasks.doc("准备附件","2027-05-11T10:00",a);
  Object.assign(parent,{uid:a,remind:true});
  Object.assign(child,{uid:b});
  parent.task.startDate="2027-05-09";
  parent.task.tags=["测试"];
  child.task.items=[{id:Tasks.uid(),title:"附件",status:0}];
  child.task.content="Markdown\n\n**Keep this.**";
  mobile.tasks.push(child,parent);
  const key=href=>kind==="caldav"?href.slice(url.length):href.split("kotaracal-")[1].replace(".json","");
  const member=id=>"kotaracal-"+id+(kind==="caldav"?".ics":".json");
  const storage=id=>kind==="caldav"?member(id):id;
  const client={
    async list(){return Object.keys(files).map(k=>({href:url+(kind==="caldav"?k:member(k)),etag:files[k].etag}));},
    async get(href){return files[key(href)];},
    async put(href,text,etag){
      const id=key(href);
      assert.equal(etag,files[id]?.etag);
      files[id]={text,etag:'"v'+(++version)+'"'};
    }
  };
  async function desktop(){await syncDav(project,{url,client},entries,async()=>{});}
  function phone(){
    const p=spawnSync(java,["-cp",cls,"app.kotaracal.mobile.Interop"],
      {encoding:"utf8",input:JSON.stringify({kind,version,files,mobile})+"\n"});
    assert.equal(p.status,0,p.stderr||String(p.error));
    ({version,files,mobile}=JSON.parse(p.stdout));
  }
  phone();
  assert.equal(mobile._davKind,kind);
  assert.equal(Object.keys(files).length,2);
  if(kind==="caldav"){
    assert.match(files[member(b)].text,/BEGIN:VTODO/);
    assert.ok(files[member(b)].text.includes("RELATED-TO;RELTYPE=PARENT:"+a));
  }
  assert.doesNotMatch(JSON.stringify(files),/remind|_dav|Mobile/);
  await desktop();
  assert.equal(entries.length,2);
  const entry=id=>entries.find(e=>e.task.id.endsWith(id));
  const row=id=>mobile.tasks.find(e=>e.uid===id);
  assert.equal(entry(b).task.parentId,entry(a).task.id);
  assert.equal(entry(a).task.dueDate,"2027-05-11");
  assert.equal(entry(b).task.content,child.task.content);
  assert.equal(entry(a).task.startDate,"2027-05-09");
  assert.equal(entry(b).task.dueDate,child.task.dueDate);
  entry(b).task={...entry(b).task,content:"桌面改写\nabc",status:2,items:[{...entry(b).task.items[0],status:1}]};
  await desktop();
  phone();
  assert.equal(row(b).task.status,2);
  assert.equal(row(b).task.content,"桌面改写\nabc");
  assert.equal(row(b).task.items[0].status,1);
  assert.equal(row(a).remind,true);
  row(a).task.title="手机改名";
  row(b).task.dueDate="2027-05-12T12:45";
  row(b).task.tags=["旅行","逗号,分号;","工作"];
  row(b).task.priority=5;
  phone();
  await desktop();
  assert.equal(entry(a).task.title,"手机改名");
  assert.equal(entry(b).task.dueDate,"2027-05-12T12:45");
  assert.deepEqual(entry(b).task.tags,row(b).task.tags);
  assert.equal(entry(b).task.priority,5);
  if(kind==="caldav"){
    // Create a new task from the Obsidian side, then edit and remove it on Android.
    const id="db03d069-5174-479a-bf05-574c556c8009";
    const task={...entry(a).task,id:project.id+":"+id,title:"桌面新建",parentId:entry(a).task.id};
    entries.push({task});
    await desktop();
    phone();
    assert.equal(row(id).task.title,task.title);
    assert.equal(row(id).parentUid,a);
    row(id).task.title="手机已收到";
    phone();
    await desktop();
    assert.equal(entry(id).task.title,"手机已收到");
    row(id).deleted=true;
    phone();
    await desktop();
    assert.ok(entry(id).problem.missing);
  }
  entry(a).task={...entry(a).task,content:"桌面版本"};
  row(a).task.content="手机版本";
  await desktop();
  phone();
  assert.equal(mobile._davConflicts,1);
  assert.equal(row(a)._davRemote.task.content,"桌面版本");
  assert.equal(row(a).task.content,"手机版本");
  assert.deepEqual(Object.keys(files).sort(),[storage(a),storage(b)].sort());
  console.log(kind+" Android → Obsidian → Android: hierarchy, dates, Markdown, status, checklists, metadata and conflict passed.");
}

// Both clients operate on the same simulated Dida365 wire records. No HTTP.
{
  let version=0, files={}, mobile=Tasks.list("Dida fixture");
  const parent=Tasks.doc("读书会","2027-04-15");
  const child=Tasks.doc("整理摘录","2027-04-15T14:00",parent.uid);
  child.task.items.push({id:Tasks.uid(),title:"第二章",status:0});
  child.task.content="**讨论题**\n第一题";
  mobile.tasks.push(child,parent);
  function phone(){
    const p=spawnSync(java,["-cp",cls,"app.kotaracal.mobile.Interop"],
      {encoding:"utf8",input:JSON.stringify({kind:"dida",version,files,mobile})+"\n"});
    assert.equal(p.status,0,p.stderr||String(p.error));
    ({version,files,mobile}=JSON.parse(p.stdout));
    assert.doesNotMatch(JSON.stringify(files),/remind|_dav|_dida|Dida fixture/);
  }
  const api=new DidaApi("fixture",async ({url,method,body})=>{
    const path=new URL(url).pathname.replace(/^\/open\/v1/,"");
    const id=path.split("/").at(-1);
    let response;
    if(method==="GET"&&path.startsWith("/project/p1/task/"))response=files[id];
    else if(method==="POST"&&path.startsWith("/task/"))response=Object.assign(files[id],JSON.parse(body));
    else if(method==="POST"&&path.endsWith("/complete"))files[path.split("/").at(-2)].status=2;
    else throw Error("Unexpected route");
    return {status:response?200:204,text:response?JSON.stringify(response):""};
  });
  phone();
  const p=await api.get("p1","new1"), c=await api.get("p1","new2");
  assert.equal(p.dueDate,parent.task.dueDate);
  assert.equal(c.dueDate,child.task.dueDate);
  assert.equal(c.content,child.task.content);
  assert.equal(c.parentId,p.id);
  assert.equal(c.items[0].title,"第二章");
  await api.update({...c,content:"来自笔记",items:[{...c.items[0],status:1}]});
  await api.complete("p1",c.id);
  phone();
  const row=uid=>mobile.tasks.find(r=>r.uid===uid);
  assert.equal(row(child.uid).task.content,"来自笔记");
  assert.equal(row(child.uid).task.status,2);
  assert.equal(row(child.uid).task.items[0].status,1);
  assert.equal(row(child.uid).parentUid,parent.uid);
  row(child.uid).task.status=0;
  row(child.uid).task.dueDate="2027-04-16T08:25";
  phone();
  const reopened=await api.get("p1",c.id);
  assert.equal(reopened.status,0);
  assert.equal(reopened.dueDate,"2027-04-16T08:25");
  await api.update({...p,title:"Desktop"});
  row(parent.uid).task.title="Mobile";
  phone();
  assert.equal(mobile._davConflicts,1);
  assert.equal(row(parent.uid)._davRemote.task.title,"Desktop");
  assert.equal(row(parent.uid).task.title,"Mobile");
  console.log("Dida365 Android → Obsidian → Android: dates, checklist, content, hierarchy, completion, reopening and conflict passed.");
}
