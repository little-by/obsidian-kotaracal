(() => {
"use strict";
const T=window.Tasks, native=window.Kotara, $=s=>document.querySelector(s);
const systemZh=navigator.language.startsWith("zh");
const esc=x=>String(x==null?"":x).replace(/[&<>"']/g,c=>({"&":"&amp;", "<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const page=$("#page"), sheet=$("#sheet"), shell=$("#shell");
let state,zh=systemZh,tab="agenda",focus=T.day(),week=false,filter="",mode="open",search=null,editing=false,dirty=false,timer,busy=false;
const lang=(a,b)=>zh?a:b;
function read(){
  try {
    const text=native?native.read():localStorage.getItem("kc-preview");
    state=text?JSON.parse(text):native?T.fresh(lang("我的清单","Personal")):T.sample(zh);
    if(state.version!==1 || !state.lists.length || state.lists.some(l=>!Array.isArray(l.tasks))) throw Error();
    zh=state.locale?state.locale==="zh":systemZh;
    if(!text && native && !native.store(JSON.stringify(state))) throw Error();
    return true;
  } catch(_){
    shell.textContent=lang("无法读取任务，原文件已保留。请重新打开应用。","Could not read tasks. Original data retained. Reopen the app.");
    return false;
  }
}
function update(fn) {
  const next=JSON.parse(JSON.stringify(state));
  try {
    fn(next);
    const text=JSON.stringify(next);
    if(native){ if(!native.store(text))throw Error(); }
    else localStorage.setItem("kc-preview",text);
  } catch(e) {
    toast(e.message==="conflict"?lang("请先处理同步冲突","Resolve sync conflicts first"):lang("保存失败，原数据已保留","Save failed. Original retained."));
    return false;
  }
  state=next;
  zh=state.locale?state.locale==="zh":systemZh;
  return true;
}
const paths={
  plus:"M12 5v14M5 12h14", back:"M15 5l-7 7 7 7", next:"M9 5l7 7-7 7",close:"M6 6l12 12M18 6L6 18",
  agenda:"M3 12h5l3-8 3 16 3-8h4",search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  menu:"M4 7h8m4 0h4M4 17h3m4 0h9M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  calendar:"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M8 3v4m8-4v4M3 10h18M8 14h1m5 0h1m-7 3h1",
  lists:"M4 4h16v6H4zM4 14h16v6H4zM8 7h1m-1 10h1",
  check:"M5 12l4 4L19 6",sub:"M5 4v9q0 2 2 2h12m-4-4 4 4-4 4",
  sync:"M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5",
  trash:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  bell:"M5 11q0-7 7-7t7 7v3l2 3H3l2-3zM10 20h4M12 2v2",
  note:"M5 3h14v13l-5 5H5zM9 8h6m-6 4h5m0 9v-5h5"
};
const icon=id=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[id]+'"/></svg>';
const btn=(action,content,label="",cls="",key="")=>'<button type="button" class="'+cls+'" data-act="'+action+'" data-key="'+esc(key)+'"'+(label?' aria-label="'+esc(label)+'"':"")+'>'+content+'</button>';
const ib=(a,i,label,key)=>btn(a,icon(i),label,"ib",key);
const mark='<svg viewBox="0 0 100 100" width="32" height="32" aria-hidden="true"><defs><linearGradient id="kotaracal-sky" x1="0.22" y1="0" x2="0.8" y2="1"><stop stop-color="#806DFF"/><stop offset=".6" stop-color="#5537D0"/><stop offset="1" stop-color="#341A9B"/></linearGradient><linearGradient id="kotaracal-fold" x1="0" y1=".35" x2=".85" y2=".7"><stop stop-color="#CABFFF"/><stop offset="1" stop-color="#9381F5"/></linearGradient><linearGradient id="kotaracal-sun" x1=".28" y1="0" x2=".72" y2="1"><stop stop-color="#FFE092"/><stop offset="1" stop-color="#FFB548"/></linearGradient></defs><path fill="url(#kotaracal-sky)" d="M50 0C72 0 83 0 91.5 8.5S100 28 100 50S100 83 91.5 91.5S72 100 50 100S17 100 8.5 91.5S0 72 0 50S0 17 8.5 8.5S28 0 50 0Z"/><path fill="url(#kotaracal-sun)" d="M21 30A12 12 0 1 1 45 30A12 12 0 1 1 21 30Z"/><path fill="url(#kotaracal-fold)" d="M15 48C15 44.8 16.8 43 20 43.6C31 45.3 41 50 51 59L48 81C39 75.5 29 72.6 20 71.2Q15 70.5 15 66Z"/><path fill="#D1C8FF" d="M48 81L61 54Q69 46 80 41.5C83.3 40.2 85 42 85 45V66Q85 70.5 80 71.2C69 72.6 61 75.6 52.5 81Q50 82.6 48 81Z"/><path fill="#fff" d="M20 71.2C32 68.7 38.8 57.2 46 46.8C53.6 35.7 62.4 27.5 72.8 22.9C76 21.5 78 23 78 26.3V50Q78 54.1 74.5 56.2C65.1 61.8 58.3 69.6 53.1 79.6C51.9 81.9 49.9 82.2 47.5 80.8C38.7 75.2 29 72.6 20 71.2Z"/></svg>';
const hills='<svg class="hills" viewBox="0 0 205 144" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><circle cx="144" cy="51" r="30" fill="#ffcf89"/><circle cx="144" cy="51" r="40" fill="none" stroke="#fbdfb4" opacity=".25"/><path fill="#b4abef" d="M0 144Q52 62 105 73T205 37v107Z"/><path fill="#8173d1" d="M0 144Q40 59 125 87T205 69v75Z"/><path fill="#423888" d="M0 144Q55 85 107 99T205 78v66Z"/><path fill="#9ce2ce" d="M55 144Q81 125 124 126T205 105v39Z"/><path fill="none" stroke="#fff" stroke-linecap="round" stroke-width="2" d="M62 43q6 0 9 5 3-5 9-5m2-12q4 0 6 3 2-3 6-3"/></svg>';
function toast(text){
  clearTimeout(timer); $("#toast").textContent=text; $("#toast").hidden=false;
  timer=setTimeout(()=>$("#toast").hidden=true,3700);
}
function displayDate(key,opts={month:"short",day:"numeric"}){
  return new Date(key+"T12:00:00").toLocaleDateString(zh?"zh-CN":"en-US",opts);
}
const listBy=(id,s=state)=>s.lists.find(l=>l.id===id);
const pair=(key,s=state)=>{
  const [id,uid]=key.split("/");
  const list=listBy(id,s);
  return [list,list.tasks.find(r=>r.uid===uid)];
};
const title=(l,r)=>l.id+"/"+r.uid;
function modal(header,body,actions="",cls=""){
  editing=cls==="editor";dirty=false;
  sheet.innerHTML='<section role="dialog" class="'+cls+'" aria-modal="true" aria-labelledby="title"><div class="top"><h2 id="title">'+esc(header)+'</h2>'+ib("close","close",lang("关闭","Close"))+'</div><div class="fields">'+body+'</div>'+(actions?'<footer>'+actions+'</footer>':"")+'</section>';
  sheet.hidden=false; shell.setAttribute("inert","");shell.setAttribute("aria-hidden","true");
  sheet.querySelector("button").focus();
}
function close(force=false){
  if(busy)return;
  if(!force&&editing&&dirty){
    if(!$("#discard")){
      const warning=document.createElement("div");warning.id="discard";
      warning.innerHTML='<b>'+lang("放弃未保存的内容？","Discard edits?")+'</b>'+btn("stay",lang("继续编辑","Keep editing"))+btn("discard",lang("放弃","Discard"),"","danger");
      sheet.querySelector("section").prepend(warning);
    }
    return;
  }
  sheet.hidden=true; sheet.textContent=""; shell.removeAttribute("inert");shell.removeAttribute("aria-hidden"); editing=false;dirty=false;
}
const primary=(act,name,key)=>btn(act,name,"","primary",key);
const alertNote=text=>'<p class="hint">'+esc(text)+'</p>';
function taskRow(l,r,depth=0,showDate=false){
  const t=r.task, key=title(l,r), date=T.dateOf(r), done=!T.open(r);
  const side=[];
  if(date&&showDate) side.push(esc(displayDate(T.lastDay(r))));
  if(date.length>10) side.push(esc(date.slice(11)));
  if(r.remind)side.push(icon("bell"));
  if(t.content) side.push(icon("note"));
  if(t.items&&t.items.length) side.push(t.items.filter(i=>i.status===1).length+"/"+t.items.length);
  if(t.tags.length) side.push(esc("#"+t.tags[0]));
  if("_davRemote" in r) side.push(lang("待处理","Conflict"));
  if(!filter)side.push(esc(l.name));
  return '<article class="row depth'+Math.min(3,depth)+(done?" done":"")+'">'+
    btn("toggle",'<i class="tick p'+esc(t.priority)+'">'+(done?icon("check"):"")+'</i>',lang("切换完成状态","Toggle completion")+" "+t.title,"box",key)+
    btn("edit",'<b>'+(depth?icon("sub"):"")+esc(t.title)+'</b>'+(side.length?'<small>'+side.join("<em>·</em>")+'</small>':""),"","task",key)+
    ib("child","sub",lang("添加子任务","Add subtask"),key)+'</article>';
}
function empty(text) {
  return '<div class="empty"><div>'+icon("note")+'</div><b>'+text+'</b>'+btn("new",lang("添加任务","Add task"),"","soft")+'</div>';
}
function group(label,rows,showDate=false){
  if(!rows.length)return "";
  return '<h3>'+esc(label)+' <small>'+rows.length+'</small></h3><div class="rows">'+rows.map(([l,r,d])=>taskRow(l,r,d,showDate)).join("")+'</div>';
}
function calendar(rows){
  const dates=T.cells(focus,week), today=T.day();
  return '<div class="calendar"><div class="line">'+ib("prev","back",lang("上一页","Previous"))+
    '<strong>'+esc(displayDate(focus,{year:"numeric",month:"long"}))+'</strong>'+ib("next","next",lang("下一页","Next"))+
    btn("today",lang("今天","Today"),"","soft right")+btn("view",week?lang("月视图","Month"):lang("周视图","Week"),"","soft")+'</div><div class="grid">'+
    (zh?"一二三四五六日".split(""):["M","T","W","T","F","S","S"]).map(d=>'<small>'+d+'</small>').join("")+
    dates.map(d=>{
      const tasks=rows.filter(([,r])=>T.open(r)&&T.scheduled(r,d));
      return btn("day",Number(d.slice(-2))+'<span>'+tasks.slice(0,3).map(([,r])=>'<i class="p'+esc(r.task.priority)+'"></i>').join("")+'</span>',
        d+" · "+tasks.length,d===focus?"active":d===today?"today":d.slice(0,7)!==focus.slice(0,7)?"muted":"",d);
    }).join("")+'</div></div>';
}
function heading(today,rows){
  const n=rows.filter(([,r])=>T.open(r)).length, pct=Math.round(100*(rows.length-n)/(rows.length||1));
  return '<div class="hero">'+hills+'<div class="copy"><strong>'+displayDate(today,{weekday:"short",month:"long",day:"numeric"})+'</strong>'+
    '<div class="number">'+n+'<span>'+lang("项待办","to do")+'</span></div>'+
    '<div class="progress"><progress max="100" value="'+pct+'"></progress>'+pct+'%</div></div></div>';
}
function listCards(){
  return '<div class="line"><h1>'+lang("我的清单","My lists")+'</h1>'+btn("newList",icon("plus")+lang("新建清单","New list"),"","soft right")+'</div>'+
    state.lists.map((l,i)=>{
      const n=l.tasks.filter(T.open).length, conflicts=l.tasks.filter(r=>"_davRemote" in r).length;
      return '<div class="listCard"><div class="line">'+btn("pick",'<i class="badge c'+i%4+'">'+icon("lists")+'</i><span><b>'+esc(l.name)+'</b><small>'+n+lang(" 项未完成"," open")+' · '+(l._davAccount?"WebDAV":lang("仅本机","On device"))+'</small></span>',"","pick",l.id)+ib("rename","menu",lang("重命名清单","Rename list"),l.id)+'</div>'+
        '<div class="line">'+(conflicts?btn("conflicts",conflicts+lang(" 个冲突"," conflicts"),"","danger",l.id):'<small>'+esc(l.synced?new Date(l.synced).toLocaleString(zh?"zh-CN":"en-US"):lang("未同步","Not synced"))+'</small>')+
        btn("sync",icon("sync")+(l._davAccount?lang("同步","Sync"):"WebDAV"),"","soft right",l.id)+'</div></div>';
    }).join("")+alertNote(lang("每个清单可单独连接一个 WebDAV 专用目录。同步由你手动发起。","Choose a dedicated WebDAV folder per list. Sync runs only on request."));
}
function render(reset=false){
  document.documentElement.lang=zh?"zh-CN":"en";
  document.documentElement.dataset.theme=state.theme;
  $("#bar").innerHTML='<span class="brand">'+mark+'KotaraCal</span>'+(!native?'<small class="demo">'+lang("演示","Demo")+'</small>':"")+
    '<span class="right"></span>'+ib("search","search",lang("搜索","Search"))+ib("settings","menu",lang("设置","Settings"));
  $("#nav").innerHTML=[["agenda",lang("日程","Agenda")],["calendar",lang("日历","Calendar")],["lists",lang("清单","Lists")]]
    .map(([id,name])=>btn("tab",icon(id)+name,"",tab===id&&search===null?"chosen":"",id)).join("")+
    btn("new",icon("plus"),lang("新建任务","Add task"),"create");
  const rows=[];
  for(const l of state.lists) for(const r of l.tasks)if(!r.deleted&&(!filter||filter===l.id||search!==null))rows.push([l,r]);
  const today=T.day();
  rows.sort((a,b)=>(T.dateOf(a[1])||"~").localeCompare(T.dateOf(b[1])||"~")||b[1].task.priority-a[1].task.priority);
  const active=rows.filter(([,r])=>T.open(r));
  const completed=rows.filter(([,r])=>!T.open(r));
  let content="";
  if(search!==null){
    content='<div class="line search"><input id="query" placeholder="'+lang("搜索标题、正文、标签和检查项","Search tasks, notes, tags, checklist")+'" value="'+esc(search)+'">'+ib("leaveSearch","close",lang("退出搜索","End search"))+'</div><div id="results"></div>';
  }else if(tab==="lists"&&!filter) content=listCards();
  else if(tab==="lists") {
    const l=listBy(filter);
    content='<div class="line">'+ib("allLists","back",lang("返回清单","Back to lists"))+'<h2>'+esc(l.name)+'</h2>'+btn("sync",icon("sync")+lang("同步","Sync"),"","right soft",filter)+'</div>';
    content+=group(lang("全部任务","All tasks"),T.tree(l.tasks.filter(r=>!r.deleted)).map(([r,d])=>[l,r,d]),true)||empty(lang("清单里还没有任务","No tasks in this list"));
  }else if(tab==="calendar"){
    content=calendar(rows)+ (group(displayDate(focus,{weekday:"short",month:"short",day:"numeric"}),rows.filter(([,r])=>T.scheduled(r,focus)))||empty(lang("这天还没有安排","Nothing scheduled")));
  }else{
    const now=rows.filter(([,r])=>T.scheduled(r,today));
    const bands=[
      ["open",lang("今日","Today")],["next",lang("接下来","Upcoming")],["later",lang("无日期","Undated")],["done",lang("已完成","Done")]
    ];
    content=heading(today,now)+'<div class="switch">'+bands.map(([id,label])=>btn("mode",label,"",mode===id?"active":"",id)).join("")+'</div>';
    let groups="";
    if(mode==="open"){
      groups=group(lang("已逾期","Overdue"),active.filter(([,r])=>T.dateOf(r)&&T.lastDay(r)<today),true)+
        group(lang("今天","Today"),now.filter(([,r])=>T.open(r)))+
        group(lang("今日已完成","Completed for today"),now.filter(([,r])=>!T.open(r)));
    }else if(mode==="done")groups=group(lang("已完成或取消","Completed or cancelled"),completed,true);
    else if(mode==="later")groups=group(lang("未安排日期","No date"),active.filter(([,r])=>!T.dateOf(r)));
    else groups=group(lang("未来安排","Upcoming tasks"),active.filter(([,r])=>(r.task.startDate||T.dateOf(r)).slice(0,10)>today),true);
    content+=groups||empty(lang("这里还没有任务","No tasks here"));
  }
  page.innerHTML=content;
  if(search!==null) showResults();
  if(reset)page.scrollTop=0;
}
function showResults(){
  const q=search.toLowerCase().trim(), rows=[];
  for(const l of state.lists)for(const r of l.tasks) {
    const t=r.task;
    if(!r.deleted && [l.name,t.title,t.content,...t.tags,...(t.items||[]).map(i=>i.title)].join(" ").toLowerCase().includes(q))rows.push([l,r]);
  }
  $("#results").innerHTML=group(lang("搜索结果","Results"),rows,true)||alertNote(lang("没有匹配的任务","No matches"));
}
const field=(label,input)=>'<label><span>'+label+'</span>'+input+'</label>';
const option=(value,label,selected)=>'<option value="'+esc(value)+'"'+(selected===value?" selected":"")+'>'+esc(label)+'</option>';
const input=(id,value,type="text")=>'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'">';
function checkItem(i){
  return '<div class="line item" data-id="'+esc(i.id)+'"><input type="checkbox" aria-label="'+lang("完成","Done")+'" '+(i.status?"checked":"")+'><input type="text" placeholder="'+lang("输入检查项","Checklist item")+'" value="'+esc(i.title)+'">'+ib("rmItem","close",lang("移除检查项","Remove item"))+'</div>';
}
function editor(key,parent){
  const [l,r]=key?pair(key):parent?pair(parent):[listBy(filter)||state.lists[0]];
  const current=key?r:null;
  if(current&&"_davRemote" in current)return conflicts(l.id);
  const def=tab==="calendar"?focus:tab==="agenda"&&mode==="later"?"":tab==="agenda"&&mode==="next"?T.add(T.day(),1):T.day();
  const t=current?current.task:T.doc("",def).task;
  const p=parent?r:l.tasks.find(a=>a.uid===current?.parentUid&&!a.deleted);
  const date=(kind,name,d)=>'<div class="time">'+field(name,input(kind,d.slice(0,10),"date"))+field(lang("时间","Time"),input(kind+"Time",d.slice(11),"time"))+'</div>';
  const inner=(p?alertNote(lang("上级任务 · ","Parent · ")+p.task.title):"")+
    '<input id="taskTitle" class="headline" aria-label="'+lang("任务标题","Title")+'" placeholder="'+lang("想完成什么？","What needs doing?")+'" value="'+esc(t.title)+'">'+
    '<textarea id="content" rows="3" placeholder="'+lang("补充说明或 Markdown 笔记","Notes or Markdown")+'">'+esc(t.content)+'</textarea>'+
    '<div class="twocol">'+field(lang("清单","List"),'<select id="list" '+(current||parent?"disabled":"")+'>'+state.lists.map(a=>option(a.id,a.name,l.id)).join("")+'</select>')+
    field(lang("优先级","Priority"),'<select id="priority">'+[0,1,3,5].map((v,i)=>option(v,(zh?["普通","低","中","高"]:["Normal","Low","Medium","High"])[i],t.priority)).join("")+'</select>')+'</div>'+
    date("due",lang("截止日期","Due"),t.isAllDay&&t.dueDate?T.lastDay({task:t}):t.dueDate)+
    '<div class="line shortcuts">'+btn("setDate",lang("今天","Today"),"","soft",T.day())+btn("setDate",lang("明天","Tomorrow"),"","soft",T.add(T.day(),1))+btn("setDate",lang("清除日期","No date"),"","soft")+'</div>'+
    '<details id="startBox" '+(t.startDate?"open":"")+'><summary>'+lang("设置开始日期","Start date")+'</summary>'+date("start",lang("开始","Start"),t.startDate)+'</details>'+
    (native?'<label class="reminder"><input id="remind" type="checkbox" '+(current?.remind?"checked":"")+'>'+lang("在此设备提醒，到期日无时间时为 09:00","Remind on this device (09:00 if all day)")+'</label>':"")+
    field(lang("标签","Tags"),input("tags",t.tags.join(", ")))+
    (t.repeatFlag?alertNote(lang("保留已有重复规则，手机端不生成下一次任务。","Repeat rule retained. This device does not generate occurrences.")):"")+
    '<div id="items">'+(t.items||[]).map(checkItem).join("")+'</div>'+btn("addItem",icon("plus")+lang("检查项","Checklist item"),"","soft");
  modal(current?lang("编辑任务","Edit task"):parent?lang("新建子任务","New subtask"):lang("新建任务","New task"),inner,
    (current?ib("delete","trash",lang("删除任务","Delete task"),key)+btn("child",icon("sub")+lang("子任务","Subtask"),"","soft",key):"")+
    primary("saveTask",lang("保存","Save"),key||""),"editor");
  sheet.dataset.parent=parent||"";
  if(!current)$("#taskTitle").focus();
}
function saveTask(key){
  const name=$("#taskTitle").value.trim(),id=$("#list").value;
  if(!name)return $("#taskTitle").focus();
  const date=type=>$("#"+type).value+($("#"+type+"Time").value?"T"+$("#"+type+"Time").value:"");
  const start=date("start"),due=date("due");
  if([start,due].some(x=>x&&!/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(x))||
      (start&&due&&(start.length!==due.length||start>due))){
    $("#startBox").open=true;
    return toast(lang("请补全日期，开始与截止需同为全天或都有时间，且先开始后截止。","Check dates, time precision and start/end order."));
  }
  const remind=!!$("#remind")?.checked;
  if(remind){
    const when=due||start;
    if(!when||new Date(when.length===10?when+"T09:00":when).getTime()<=Date.now())return toast(lang("提醒时间须在未来","Choose a future time"));
  }
  const parent=sheet.dataset.parent;
  const record=key?pair(key)[1]:T.doc(name,"",parent?pair(parent)[1].uid:undefined);
  const tags=$("#tags").value===record.task.tags.join(", ")?record.task.tags:
    [...new Set($("#tags").value.split(/[,，]/).map(x=>x.trim()).filter(Boolean))];
  const items=Array.from(sheet.querySelectorAll(".item")).map(el=>({
    id:el.dataset.id,title:el.querySelector('[type=text]').value.trim(),status:el.querySelector('[type=checkbox]').checked?1:0
  })).filter(x=>x.title);
  const task={...record.task,title:name,content:$("#content").value,priority:+$("#priority").value,startDate:start,dueDate:due,
    isAllDay:(start||due).length<=10,tags};
  if(record.task.items||items.length)task.items=items;
  if(task.isAllDay&&start&&due&&(due>start||(record.task.startDate===start&&record.task.dueDate>start)))task.dueDate=T.add(due,1);
  if(!update(s=>{
    const l=listBy(id,s);
    const row={...record,task,remind};
    if(key)l.tasks[l.tasks.findIndex(x=>x.uid===row.uid)]=row;
    else l.tasks.push(row);
  }))return;
  close(true);
  if(!key) {
    search=null;
    if(tab==="calendar"&&(due||start))focus=(due||start).slice(0,10);
    if(tab==="lists"&&!filter)filter=id;
    if(tab==="agenda") mode=!(due||start)?"later":(start||due).slice(0,10)>T.day()?"next":"open";
  }
  render();
  if(remind)native.notifications();
  toast(lang("已保存到「","Saved to “")+listBy(id).name+(zh?"」":"”"));
}
function del(key){
  const [l,r]=pair(key),n=T.family(l.tasks,r.uid).size-1;
  modal(lang("移到回收站？","Move to trash?"),'<b>'+esc(r.task.title)+'</b>'+
    alertNote((n?lang("包含 "+n+" 个子任务。","Includes "+n+" subtasks. "):"")+
      (l._davAccount?lang("下次同步将删除服务器对应任务。同步前可以还原。","Next sync will delete these from the server. Restore before syncing."):lang("可以在设置的回收站恢复。","Restore in Settings → Trash."))),
    btn("close",lang("取消","Cancel"))+btn("remove",lang("移到回收站","Move to trash"),"","danger",key));
}
function listForm(id){
  modal(id?lang("重命名清单","Rename list"):lang("新建清单","New list"),field(lang("名称","Name"),input("listName",id?listBy(id).name:""))+
    alertNote(lang("名称仅在此设备显示。","List names stay on this device.")),primary("saveList",lang("保存","Save"),id),"editor");
  $("#listName").focus();
}
function settings(){
  modal(lang("设置","Settings"),field(lang("语言","Language"),'<select id="locale">'+option("",lang("跟随系统","System"),state.locale)+option("zh","简体中文",state.locale)+option("en","English",state.locale)+'</select>')+
    field(lang("外观","Appearance"),'<select id="theme">'+["auto","light","dark"].map((v,i)=>option(v,(zh?["跟随系统","浅色","深色"]:["System","Light","Dark"])[i],state.theme)).join("")+'</select>')+
    btn("trash",icon("trash")+lang("回收站","Trash"),"","soft")+
    '<h3>KotaraCal · 0.1.1</h3>'+alertNote(native?
      lang("任务保存在应用私有目录。前往「清单」手动连接 WebDAV，选择与桌面插件相同的专用目录。任务内容和检查项会以可读形式保存在服务器。请先备份。提醒使用设备本地时间，省电策略可能使通知延迟。","Tasks stay in app storage. In Lists, sync manually to the same dedicated WebDAV folder as your desktop plugin. Tasks and checklist items are readable on the server. Back up first. Reminders use device time and can be delayed by battery settings."):
      lang("本页使用虚构数据，在当前浏览器中保留更改。同步和通知仅在 Android 客户端可用。","Fictional data. Changes stay in this browser. Sync and notifications require the Android app."))+
    alertNote(lang("独立开发的开源应用。权利问题可在发布仓库 Issues 或发布平台反馈，请勿公开证件或账号资料。核实后将及时更正、替换或移除相关内容。","Independent open-source app. Report rights concerns to the publishing platform or repository. Keep private details out of issues. Confirmed issues will be corrected or removed."))+
    (native?btn("license",lang("开源许可","License"),"","soft"):btn("reset",lang("重置演示","Reset demo"),"","soft")),
    primary("saveSettings",lang("应用","Apply")));
}
function trash(){
  let html="";
  for(const l of state.lists)for(const r of l.tasks)if(r.deleted){
    html+='<div class="line"><span>'+esc(l.name)+" · "+esc(r.task.title)+'</span>'+btn("restore",lang("还原","Restore"),"","soft right",title(l,r))+'</div>';
  }
  modal(lang("回收站","Trash"),html||alertNote(lang("回收站为空","Trash is empty")));
}
function conflicts(id){
  const l=listBy(id),pending=l.tasks.filter(x=>"_davRemote" in x);
  const r=pending.find(x=>x._davRemote||!l.tasks.some(c=>c.parentUid===x.uid))||pending[0];
  if(!r){ close();render();return toast(lang("选择已保存，请再次同步","Choices saved. Sync again.")); }
  const details=row=>!row||row.deleted?lang("已删除","Deleted"):
    '<b>'+esc(row.task.title)+'</b><pre>'+esc(row.task.content)+'</pre><small>'+esc(row.task.isAllDay?T.lastDay(row):T.dateOf(row))+'</small><details><summary>'+lang("全部字段","All fields")+'</summary><pre>'+esc(JSON.stringify({parentUid:row.parentUid,task:row.task},null,2))+'</pre></details>';
  modal(lang("选择保留的版本","Resolve changes"),'<h3>'+lang("本机","Device")+'</h3>'+details(r)+'<h3>'+lang("服务器","Server")+'</h3>'+details(r._davRemote)+
    alertNote(lang("未选版本将被舍弃。选择后需再次同步。","The other version is discarded. Sync again to apply.")),
    btn("remote",lang("保留服务器","Keep server"),"","soft",title(l,r))+primary("local",lang("保留本机","Keep device"),title(l,r)));
}
function sync(id){
  if(!native)return toast(lang("请在安卓客户端使用 WebDAV","Use WebDAV in the Android app"));
  if(listBy(id).tasks.some(r=>"_davRemote" in r))return conflicts(id);
  busy=true;
  modal(lang("同步清单","Sync list"),alertNote(lang("正在准备 WebDAV 同步…","Preparing WebDAV sync…")));
  native.sync(id);
}
window.syncStarted=()=>modal(lang("同步清单","Sync list"),alertNote(lang("正在核对并同步任务，请保持应用开启…","Checking and syncing tasks. Keep the app open…")));
window.onSync=code=>{
  busy=false;close(true);
  if(!read())return;
  render();
  const messages={
    OK:lang("同步完成","Sync complete"), DAV_ACCOUNT:lang("此清单已绑定其他目录或账号，请新建清单。","Use the original folder and account or create a new list."),
    DAV_ADDRESS:lang("请使用专用目录的 HTTPS 直链","Use a direct HTTPS folder URL"),
    DAV_BUSY:lang("仍在同步，请稍后重试。","Sync is still running. Try again later."),
    DAV_LOGIN_UNSAVED:lang("同步完成，凭据未能保存。","Synced. Could not remember login."),
    DAV_ETAG:lang("服务器缺少强 ETag，已暂停","Strong ETag required"),
    DAV_HIERARCHY:lang("父子任务关系有冲突，请核对数据","Check for missing parents or cycles"),
    DAV_TASK:lang("服务器任务格式异常","Invalid task document"), DAV_LIST:lang("服务器目录响应不完整","Invalid folder response"),
    DAV_CHANGED:lang("同步时数据发生变化，请重新同步","Data changed. Sync again."),
    DAV_SIZE:lang("清单或文件过大","List or file too large"),
    DAV_NETWORK:lang("连接失败，请检查网络、地址和证书","Check connection, address and certificate"),
    DAV_HTTP_401:lang("请核对账号和应用专用密码","Check username and app password")
  };
  if(code==="CANCEL")return;
  if(code==="OK"&&state.lists.some(l=>l.tasks.some(r=>"_davRemote" in r))){
    tab="lists";filter="";render();toast(lang("请在清单中处理冲突","Review conflicts under Lists"));return;
  }
  toast(messages[code]||lang("同步失败，未确认的修改可重试。","Sync failed. Retry pending changes. ")+code);
};
window.onNotification=allowed=>{if(!allowed)toast(lang("未授权通知。请在系统设置中开启。","Enable notifications in Android settings."));};
function back(){
  if(!sheet.hidden)close();
  else if(search!==null){search=null;render();}
  else if(filter){filter="";render(true);}
  else if(tab!=="agenda"){tab="agenda";render(true);}
  else return false;
  return true;
}
window.goBack=back;
document.addEventListener("keydown",e=>{if(e.key==="Escape")back();});
document.addEventListener("input",e=>{
  if(editing)dirty=true;
  if(e.target.id==="query"){search=e.target.value;showResults();}
});
document.addEventListener("click",e=>{
  if(busy)return;
  if(e.target===sheet)return close();
  const b=e.target.closest("[data-act]");
  if(!b||(!sheet.hidden&&!sheet.contains(b)))return;
  const {act,key}=b.dataset;
  switch(act){
    case "close":return close();
    case "stay":return $("#discard").remove();
    case "discard":return close(true);
    case "tab":tab=key;search=null;filter="";break;
    case "mode":mode=key;break;
    case "view":week=!week;break;
    case "day":focus=key;break;
    case "today":focus=T.day();break;
    case "prev":case "next":{const d=act==="next"?1:-1;focus=week?T.add(focus,d*7):T.add(focus,0,d);break;}
    case "search": search="";render(true);$("#query").focus();return;
    case "leaveSearch":search=null;break;
    case "new":return editor();
    case "edit":return editor(key);
    case "child":if(editing&&dirty)return toast(lang("请先保存修改","Save your changes first"));return editor("",key);
    case "addItem":dirty=true;$("#items").insertAdjacentHTML("beforeend",checkItem({id:T.uid(),title:""}));return $("#items .item:last-child input[type=text]").focus();
    case "rmItem":dirty=true;return b.closest(".item").remove();
    case "setDate":dirty=true;$("#due").value=key;if(!key)for(const p of ["dueTime","start","startTime"])$("#"+p).value="";return;
    case "saveTask":return saveTask(key);
    case "delete":return del(key);
    case "remove":if(update(s=>{const [l,r]=pair(key,s);T.remove(l,r.uid);})){close(true);render();}return;
    case "toggle":{
      if("_davRemote" in pair(key)[1])return conflicts(pair(key)[0].id);
      update(s=>{const t=pair(key,s)[1].task;t.status=t.status===0?2:0;});return render();
    }
    case "newList":return listForm();
    case "rename":return listForm(key);
    case "saveList":{
      const name=$("#listName").value.trim();
      if(!name||state.lists.some(l=>l.name===name&&l.id!==key))return toast(lang("请填写不重复的清单名","Choose a unique list name"));
      if(update(s=>{if(key)listBy(key,s).name=name;else s.lists.push(T.list(name));})){close(true);render();}return;
    }
    case "pick":filter=key;break;
    case "allLists":filter="";break;
    case "settings":return settings();
    case "saveSettings":if(update(s=>{s.locale=$("#locale").value;s.theme=$("#theme").value;})){close(true);render();}return;
    case "trash":return trash();
    case "restore":{
      if(update(s=>{
        const [l,r]=pair(key,s);
        if("_davRemote" in r)throw Error("conflict");
        delete r.deleted;
        if(r.parentUid&&!l.tasks.some(p=>p.uid===r.parentUid&&!p.deleted))delete r.parentUid;
      })){render();trash();}return;
    }
    case "conflicts":return conflicts(key);
    case "local":case "remote":{
      const [l,r]=pair(key);
      if(native.resolve(l.id,r.uid,act==="local")&&read()){render();conflicts(l.id);}
      else toast(lang("请核对父子关系后重试","Check parent relationships and retry"));
      return;
    }
    case "license":return native.license();
    case "reset":if(!native){localStorage.removeItem("kc-preview");location.reload();}return;
    case "sync":return sync(key);
  }
  render(true);
});
let gesture;
page.addEventListener("touchstart",e=>{gesture=e.target.closest(".calendar")?e.touches[0]:null;},{passive:true});
page.addEventListener("touchend",e=>{
  if(!gesture)return;
  const x=e.changedTouches[0].clientX-gesture.clientX,y=e.changedTouches[0].clientY-gesture.clientY;
  gesture=null;
  if(Math.abs(x)>55&&Math.abs(y)<40)page.querySelector(x<0?"[data-act=next]":"[data-act=prev]").click();
});
let observed=T.day();
function rollover(){
  const day=T.day();
  if(day===observed||!sheet.hidden||search!==null)return;
  if(focus===observed)focus=day;
  observed=day;render();
}
document.addEventListener("visibilitychange",rollover);
setInterval(rollover,60000);
if(read())render(true);
})();
