// Run in the combined project after tests/dav.ps1. No device, live account or network.
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { syncDav } from "../../src/dav-sync.ts";
import "../app/src/main/assets/tasks.js";

const root=fileURLToPath(new URL("../build",import.meta.url));
const java=process.env.JAVA_HOME?join(process.env.JAVA_HOME,"bin","java"):"java";
const cls=join(root,"dav-tests")+delimiter+(process.argv[2]||join(root,"android-json-test.jar"));
const a="68de11b0-dc30-4671-8616-74dd5c99bdce", b="283bf92f-dab3-4201-b99c-613bdd7394c2";
const project={id:"dav:check",kind:"webdav",name:"Work",enabled:true}, entries=[];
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
const uid=href=>href.split("kotaracal-")[1].replace(".json","");
const client={
  async list(){return Object.keys(files).map(k=>({href:url+"kotaracal-"+k+".json",etag:files[k].etag}));},
  async get(href){return files[uid(href)];},
  async put(href,text,etag){
    const id=uid(href);
    assert.equal(etag,files[id]?.etag);
    files[id]={text,etag:'"v'+(++version)+'"'};
  }
};
async function desktop(){await syncDav(project,{url,client},entries,async()=>{});}
function phone(){
  const p=spawnSync(java,["-cp",cls,"app.kotaracal.mobile.Interop"],
    {encoding:"utf8",input:JSON.stringify({version,files,mobile})+"\n"});
  assert.equal(p.status,0,p.stderr||String(p.error));
  ({version,files,mobile}=JSON.parse(p.stdout));
}
phone();
assert.doesNotMatch(JSON.stringify(files),/remind|_dav|Mobile/);
await desktop();
assert.equal(entries.length,2);
const entry=id=>entries.find(e=>e.task.id.endsWith(id));
const row=id=>mobile.tasks.find(e=>e.uid===id);
assert.equal(entry(b).task.parentId,entry(a).task.id);
assert.equal(entry(a).task.dueDate,"2027-05-11");
assert.equal(entry(b).task.content,child.task.content);
entry(b).task={...entry(b).task,content:"桌面改写\nabc",status:2,items:[{...entry(b).task.items[0],status:1}]};
await desktop();
phone();
assert.equal(row(b).task.status,2);
assert.equal(row(b).task.content,"桌面改写\nabc");
assert.equal(row(b).task.items[0].status,1);
assert.equal(row(a).remind,true);
row(a).task.title="手机改名";
phone();
await desktop();
assert.equal(entry(a).task.title,"手机改名");
entry(a).task={...entry(a).task,content:"桌面版本"};
row(a).task.content="手机版本";
await desktop();
phone();
assert.equal(mobile._davConflicts,1);
assert.equal(row(a)._davRemote.task.content,"桌面版本");
assert.equal(row(a).task.content,"手机版本");
assert.deepEqual(Object.keys(files).sort(),[a,b].sort());
console.log("Android → Obsidian → Android: hierarchy, dates, Markdown, status, checklists, metadata and conflict passed.");
