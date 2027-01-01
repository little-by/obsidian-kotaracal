(() => {
"use strict";
const T=window.Tasks, native=window.Kotara, $=s=>document.querySelector(s);
const systemZh=navigator.language.startsWith("zh");
const esc=x=>String(x==null?"":x).replace(/[&<>"']/g,c=>({"&":"&amp;", "<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const page=$("#page"), sheet=$("#sheet"), shell=$("#shell");
let state,zh=systemZh,tab="agenda",focus=T.day(),filter="",mode="open",search=null,editing=false,dirty=false,timer,busy=false;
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
  flow:"M12 2v20M8 6l4-4 4 4M8 18l4 4 4-4",
  showDone:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 12l3 3 5-6",
  menu:"M4 7h8m4 0h4M4 17h3m4 0h9M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  calendar:"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M8 3v4m8-4v4M3 10h18M8 14h1m5 0h1m-7 3h1",
  lists:"M4 4h16v6H4zM4 14h16v6H4zM8 7h1m-1 10h1",
  check:"M5 12l4 4L19 6",sub:"M5 4v9q0 2 2 2h12m-4-4 4 4-4 4",
  sync:"M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5",
  trash:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  bell:"M5 11q0-7 7-7t7 7v3l2 3H3l2-3zM10 20h4M12 2v2",
  editFlag:"M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0",
  editTag:"M3 4h9l9 9-8 8-10-10zM8 8h.01",
  editChevron:"M6 9l6 6 6-6",
  note:"M5 3h14v13l-5 5H5zM9 8h6m-6 4h5m0 9v-5h5"
};
const icon=id=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[id]+'"/></svg>';
const btn=(action,content,label="",cls="",key="")=>'<button type="button" class="'+cls+'" data-act="'+action+'" data-key="'+esc(key)+'"'+(label?' aria-label="'+esc(label)+'"':"")+'>'+content+'</button>';
const ib=(a,i,label,key)=>btn(a,icon(i),label,"ib",key);
const mark='<svg viewBox="0 0 100 100" width="32" height="32" aria-hidden="true"><path fill="#5846C7" d="M21 11H23.5V15A6.5 6.5 0 0 0 36.5 15V11H63.5V15A6.5 6.5 0 0 0 76.5 15V11H79C89 11 97 19 97 29V79C97 89 89 97 79 97H21C11 97 3 89 3 79V29C3 19 11 11 21 11Z"/><path fill="#FFFFFF" d="M28 37.5A5.7 5.7 0 0 1 39.4 37.5V52L60.1 33.6C62.6 31.2 66.1 31.2 68.3 33.5C70.5 35.8 70.3 39.2 67.8 41.5L50 57Q53 57 55.4 59.4L72.5 76.1C75 78.6 75 82 72.7 84.3C70.4 86.6 66.9 86.5 64.5 84.1L44.6 64C42.5 61.9 39.4 62.7 39.4 65.6V80.4A5.7 5.7 0 0 1 28 80.4Z"/><path fill="#74F2BD" d="M26 7A4 4 0 0 1 34 7V15A4 4 0 0 1 26 15ZM66 7A4 4 0 0 1 74 7V15A4 4 0 0 1 66 15Z"/></svg>';
const hills='<svg class="hills" viewBox="0 0 205 144" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><circle cx="144" cy="51" r="30" fill="#ffcf89"/><circle cx="144" cy="51" r="40" fill="none" stroke="#fbdfb4" opacity=".25"/><path fill="#b4abef" d="M0 144Q52 62 105 73T205 37v107Z"/><path fill="#8173d1" d="M0 144Q40 59 125 87T205 69v75Z"/><path fill="#423888" d="M0 144Q55 85 107 99T205 78v66Z"/><path fill="#9ce2ce" d="M55 144Q81 125 124 126T205 105v39Z"/><path fill="none" stroke="#fff" stroke-linecap="round" stroke-width="2" d="M62 43q6 0 9 5 3-5 9-5m2-12q4 0 6 3 2-3 6-3"/></svg>';
function toast(text){
  clearTimeout(timer); $("#toast").textContent=text; $("#toast").hidden=false;
  timer=setTimeout(()=>$("#toast").hidden=true,3700);
}
function displayDate(key,opts={month:"short",day:"numeric"}){
  return new Date(key+"T12:00:00").toLocaleDateString(zh?"zh-CN":"en-US",opts);
}
const listBy=(id,s=state)=>s.lists.find(l=>l.id===id);
// Before protocol selection, every bound list used WebDAV.
const isDida=l=>l._davKind==="dida";
const protocol=l=>isDida(l)?lang("滴答清单","Dida365"):l._davKind==="caldav"?"CalDAV":"WebDAV";
const source=l=>isDida(l)?[protocol(l),l._didaProject==="inbox"?lang("收集箱","Inbox"):l._didaName].filter(Boolean).join(" · "):protocol(l);
const repeatHelp=()=>lang("请在滴答清单处理重复任务的完成状态，再返回同步。","Change completion of repeating tasks in Dida365, then sync again.");
const syncButton=l=>btn("sync",icon("sync")+(l._davAccount?lang("同步","Sync"):lang("连接","Connect")),
  (l._davAccount?lang("同步 ","Sync ")+source(l):lang("连接滴答清单、WebDAV 或 CalDAV","Connect Dida365, WebDAV or CalDAV"))+" · "+l.name,"right soft",l.id);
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
let pendingEditor=null;
function close(force=false){
  if(busy)return;
  if(pendingEditor){
    const draft=pendingEditor;
    pendingEditor=null;
    if(!force){
      sheet.replaceChildren(draft.form);
      editing=true;
      dirty=draft.dirty;
      sheet.querySelector(".fields").scrollTop=draft.offset;
      sheet.querySelector("[data-act=delete]").focus();
      return;
    }
  }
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
// A task ending at midnight does not extend into the next day's schedule.
function clockOnDay(r,day){
  const {startDate,dueDate}=r.task;
  if(startDate?.slice(0,10)===day)return startDate.slice(11,16);
  return dueDate?.slice(0,10)===day?dueDate.slice(11,16):"";
}
function taskRow(l,r,depth=0,showDate=false,day=""){
  const t=r.task, key=title(l,r), date=T.dateOf(r), done=!T.open(r);
  const side=[];
  if(date&&showDate) side.push(esc(displayDate(T.lastDay(r))));
  const clock=clockOnDay(r,day||T.lastDay(r));
  if(clock) side.push(esc(clock));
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
function group(label,rows,showDate=false,day=""){
  if(!rows.length)return "";
  return '<h3>'+esc(label)+' <small>'+rows.length+'</small></h3><div class="rows">'+rows.map(([l,r,d])=>taskRow(l,r,d,showDate,day)).join("")+'</div>';
}
const calendarMode=()=>["week","scroll"].includes(state.calendarMode)?state.calendarMode:"month";
// Older builds stored only the active view. Remember the month preference
// separately while in Week and keep the original mode values for compatibility.
const continuousMonth=()=>calendarMode()==="scroll"||(calendarMode()==="week"&&state.continuous===true);
// Keep completed tasks visible for existing installations until explicitly hidden.
const calendarDone=()=>state.calendarDone!==false;
const emptyDay=()=>calendarDone()?lang("这天还没有安排","Nothing scheduled"):lang("这天没有未完成的任务","No open tasks");
function calendarSwitch(action,label,short,checked){
  return '<button type="button" class="cal-switch '+(action==="flow"?"scroll-switch":"done-switch")+'" data-act="'+action+
    '" role="switch" aria-label="'+label+'" aria-checked="'+checked+'">'+icon(action)+
    '<span class="full">'+label+'</span><span class="short">'+short+'</span><i aria-hidden="true"></i></button>';
}
const monthTitle=d=>displayDate(d,{year:"numeric",month:"long"});
const weekdays=()=> (zh?"一二三四五六日".split(""):["Mo","Tu","We","Th","Fr","Sa","Su"]).map(d=>'<small>'+d+'</small>').join("");
function calendar(rows){
  const week=calendarMode()==="week", today=T.day(), continuous=continuousMonth();
  const tabs=[["month",lang("月历","Month")],["week",lang("周历","Week")]];
  const controls='<div class="cal-controls"><div class="line">'+
    '<strong id="calMonth">'+esc(monthTitle(focus))+'</strong>'+
    '<div class="tools right">'+ib("prev","back",lang("上一页","Previous"))+
    btn("today",lang("今天","Today"))+ib("next","next",lang("下一页","Next"))+'</div></div>'+
    '<div class="line month-options"><div class="switch cal-tabs" role="group" aria-label="'+lang("日历视图","Calendar view")+'">'+
    tabs.map(([id,label])=>{
      const active=id===(week?"week":"month");
      return '<button type="button" data-act="view" data-key="'+id+'" aria-pressed="'+active+'" class="'+(active?"active":"")+'">'+label+'</button>';
    }).join("")+'</div>'+(week?"":calendarSwitch("flow",lang("连续滚动","Continuous scroll"),lang("连续","Scroll"),continuous))+
    calendarSwitch("showDone",lang("显示已完成","Show completed"),lang("已完成","Done"),calendarDone())+'</div></div>';
  if(!week){
    const hint=continuous?lang("连续月历，上下滑动浏览","Continuous calendar, scroll up or down"):
      lang("整月日历，左右滑动翻月","Month calendar, swipe left or right to change months");
    return controls+'<div class="week-labels">'+weekdays()+'</div>'+
      '<div class="week-scroll '+(continuous?"flow":"paged")+'" tabindex="0" role="region" aria-label="'+hint+'"></div>';
  }
  return '<div class="calendar">'+controls+'<div class="grid">'+weekdays()+
    T.cells(focus,true).map(d=>{
      const tasks=rows.filter(([,r])=>T.scheduled(r,d)).sort((a,b)=>Number(T.open(b[1]))-Number(T.open(a[1])));
      return btn("day",Number(d.slice(-2))+'<span>'+tasks.slice(0,3).map(([,r])=>'<i class="'+(T.open(r)?"p"+esc(r.task.priority):"finished")+'"></i>').join("")+'</span>',
        d+" · "+tasks.length,d===focus?"active":d===today?"today":d.slice(0,7)!==focus.slice(0,7)?"muted":"",d);
    }).join("")+'</div></div>';
}

// Index once per render, using the same inclusive last day as the editor.
// Keep unscheduled tasks in Agenda and avoid expanding long spans into years of dates.
function schedule(rows){
  return rows.filter(([,r])=>T.dateOf(r)).map(([list,r])=>({
    list,r,first:(r.task.startDate||T.dateOf(r)).slice(0,10),last:T.lastDay(r),
    time:(r.task.startDate||T.dateOf(r)).slice(11,16)
  })).sort((a,b)=>Number(T.open(b.r))-Number(T.open(a.r))||a.time.localeCompare(b.time)||
    b.r.task.priority-a.r.task.priority);
}

function taskStrip({list,r},day){
  const t=r.task, completed=!T.open(r), clock=clockOnDay(r,day);
  const label=[day,clock,t.title,list.name,completed?lang("已完成或取消","Completed or cancelled"):""].filter(Boolean).join(" · ");
  return btn("edit",(clock?'<time>'+esc(clock)+'</time>':"")+'<span>'+esc(t.title)+'</span>',label,
    "task-strip p"+esc(t.priority)+(completed?" finished":""),title(list,r));
}
function calendarCell(day,items,count,today,layout){
  const more=count-items.length, number=Number(day.slice(-2));
  const text=number===1&&!(more&&layout.short)?lang(Number(day.slice(5,7))+"月1日",displayDate(day)):number;
  const classes=["date-cell"];
  if(layout.month&&day.slice(0,7)!==layout.month)classes.push("other");
  if(more)classes.push("has-more");
  if(day===today)classes.push("is-today");
  if(day===focus)classes.push("is-selected");
  if(number<=7)classes.push("starts-month");
  if(number===1)classes.push("first-day");
  return '<div class="'+classes.join(" ")+'" data-date="'+day+'" data-act="openDay" data-key="'+day+'">'+
    btn("openDay",'<span>'+esc(text)+'</span>',day+" · "+count,"date-number",day)+
    '<div class="strips'+(count>2?" dense":"")+(more?" crowded":"")+'">'+items.map(task=>taskStrip(task,day)).join("")+
    (more?btn("openDay","+"+more,lang("另有 "+more+" 项，查看全天",more+" more, view day"),"more-tasks",day):"")+
    '</div></div>';
}

// Append only the newly exposed weeks. Calendar dates are civil days, so a
// time-zone change or a daylight-saving transition must not skip a column.
function calendarWeeks(first,count,spans,today,layout){
  const days=Array.from({length:7*count},(_,i)=>T.add(first,i)), last=days[days.length-1];
  const limit=layout.limit;
  const buckets=days.map(()=>({items:[],count:0}));
  const index=key=>Math.round((Date.parse(key)-Date.parse(first))/86400000);
  for(const span of spans){
    if(span.last<first||span.first>last)continue;
    const end=span.last>=last?days.length-1:index(span.last);
    for(let i=span.first<=first?0:index(span.first);i<=end;i++){
      const bucket=buckets[i];
      if(++bucket.count<=limit)bucket.items.push(span);
    }
  }
  return days.map((day,i)=>{
    const b=buckets[i];
    return (i%7===0?'<div class="week-row" data-monday="'+day+'">':"")+
      calendarCell(day,b.items,b.count,today,layout)+(i%7===6?"</div>":"");
  }).join("");
}

// A week occupies the same fraction of the calendar in both month modes.
// Keep the 53 px minimum in sync with .week-row for short landscape panes.
function monthLayout(root,paged){
  const days=T.cells(focus,false),weeks=days.length/7;
  const height=root.clientHeight?Math.max(53,root.clientHeight/weeks):110;
  const limit=height>=156?3:height>=98?2:1;
  const short=height<84,single=limit===2&&height<109;
  root.dataset.weeks=String(weeks);
  root.dataset.size=limit===3?"roomy":short?"short":single?"single":"regular";
  return {month:paged?focus.slice(0,7):null,first:days[0],weeks,height,limit,short};
}

let monthGrid=null;
function mountMonth(rows,position){
  const root=$(".week-scroll"), spans=schedule(rows), today=T.day();
  const header=$("#calMonth");
  function select(day,scrolling=false){
    const changed=day.slice(0,7)!==focus.slice(0,7);
    focus=day;
    if(changed){
      header.textContent=monthTitle(day);
      if(!scrolling)grid.repaint();
    }
    root.querySelector(".is-selected")?.classList.remove("is-selected");
    root.querySelector('[data-date="'+day+'"]')?.classList.add("is-selected");
  }
  const grid=monthGrid={root,spans,select};
  if(calendarMode()==="scroll")mountStream(grid,today,position);
  else mountPage(grid,today,position);
  grid.repaint();
  const resize=()=>{if(root.isConnected)grid.repaint();};
  if(typeof ResizeObserver!=="undefined"){
    const observer=new ResizeObserver(resize);
    observer.observe(root);
    grid.disconnect=()=>observer.disconnect();
  }else{
    window.addEventListener("resize",resize);
    grid.disconnect=()=>window.removeEventListener("resize",resize);
  }
}

function mountPage(grid,today,position){
  const {root,spans}=grid;
  let previous;
  grid.repaint=()=>{
    const layout=monthLayout(root,true);
    if(previous?.month!==layout.month||previous.limit!==layout.limit||previous.short!==layout.short){
      root.innerHTML=calendarWeeks(layout.first,layout.weeks,spans,today,layout);
    }
    previous=layout;
    if(position?.month===layout.month)root.scrollTop=position.offset;
    position=null;
    // Even in a short landscape pane the selected date must be reachable.
    const row=root.querySelector(".is-selected")?.parentElement;
    if(row&&root.clientHeight&&root.scrollHeight>root.clientHeight){
      if(row.offsetTop<root.scrollTop)root.scrollTop=row.offsetTop;
      else if(row.offsetTop+row.offsetHeight>root.scrollTop+root.clientHeight)
        root.scrollTop=row.offsetTop+row.offsetHeight-root.clientHeight;
    }
  };
  grid.getPosition=()=>({month:focus.slice(0,7),offset:root.scrollTop});
}

function mountStream(grid,today,position){
  const {root,spans,select}=grid;
  const rowsCount=33, step=10, pad=6;
  let first,layout,stride,reference;
  grid.repaint=()=>{
    // Remember the visible Monday and offset *before* resizing any rows.
    const row=layout?root.scrollTop/stride:step+(position?.fraction||0);
    const next=monthLayout(root,false);
    reference=focus.slice(0,7);
    if(!first)first=T.add(position?.start||next.first,-7*step);
    if(!layout||next.limit!==layout.limit||next.short!==layout.short){
      root.innerHTML=calendarWeeks(first,rowsCount,spans,today,next);
    }
    // CSS fractional pixels accumulate over 33 rows. Use the rendered stride,
    // not offsetHeight, which rounds every row to an integer.
    const height=root.firstElementChild.getBoundingClientRect().height||next.height;
    if(height!==stride){
      let top=row*height;
      if(!layout&&!position&&root.clientHeight&&root.clientHeight<next.weeks*height){
        const selected=root.querySelector(".is-selected").parentElement;
        top=Math.max(top,selected.offsetTop+height-root.clientHeight);
      }
      root.scrollTop=top;
    }
    layout=next;
    stride=height;
  };
  grid.getPosition=()=>{
    const top=Math.max(0,root.scrollTop)/stride, i=Math.floor(top);
    return {start:T.add(first,i*7),fraction:top-i};
  };
  // A different month can have a different number of weeks. Wait for finger
  // and momentum scrolling to finish before changing the scale.
  const settle=()=>{
    clearTimeout(grid.timer);
    if(root.isConnected&&reference!==focus.slice(0,7))grid.repaint();
  };
  root.addEventListener("scrollend",settle);
  // Native WebView momentum does the scrolling. Keep a bounded band of DOM
  // rows and compensate for the exact height of any rows inserted or removed.
  root.addEventListener("scroll",()=>{
    if(!root.isConnected||!root.clientHeight||!sheet.hidden)return;
    const h=stride,top=root.scrollTop,view=root.clientHeight;
    if(top<pad*h){
      first=T.add(first,-7*step);
      root.insertAdjacentHTML("afterbegin",calendarWeeks(first,step,spans,today,layout));
      for(let i=0;i<step;i++)root.lastElementChild.remove();
      root.scrollTop=top+step*h;
    }else if(top+view>(rowsCount-pad)*h){
      root.insertAdjacentHTML("beforeend",calendarWeeks(T.add(first,rowsCount*7),step,spans,today,layout));
      for(let i=0;i<step;i++)root.firstElementChild.remove();
      first=T.add(first,7*step);
      root.scrollTop=top-step*h;
    }
    const selected=root.querySelector(".is-selected");
    const y=selected?selected.parentElement.offsetTop-root.scrollTop:-h;
    // Keep the chosen day while its date is visible. On a short landscape
    // screen the next date label may not be on screen yet.
    const label=selected?.querySelector(".date-number").offsetHeight||32;
    if(y+label<=0||y>=view){
      const middle=Math.floor((root.scrollTop+view/2)/h);
      const next=Math.ceil(root.scrollTop/h);
      const row=next*h<root.scrollTop+view?Math.max(next,middle):middle;
      if(root.children[row]!==selected?.parentElement)select(T.add(first,7*row+3),true);
    }
    if(!("onscrollend" in root)&&reference!==focus.slice(0,7)){
      clearTimeout(grid.timer);
      grid.timer=setTimeout(settle,140);
    }
  },{passive:true});
}
function showCalendarDay(day){
  monthGrid.select(day);
  const entries=monthGrid.spans.filter(s=>s.first<=day&&s.last>=day);
  const date=displayDate(day,{weekday:"short",month:"short",day:"numeric"});
  modal(date,entries.length?'<div class="rows">'+entries.map(({list,r})=>taskRow(list,r,0,false,day)).join("")+'</div>':
    alertNote(emptyDay()),
    primary("new",icon("plus")+lang("添加任务","Add task")),"calendar-day");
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
      return '<div class="listCard"><div class="line">'+btn("pick",'<i class="badge c'+i%4+'">'+icon("lists")+'</i><span><b>'+esc(l.name)+'</b><small>'+n+lang(" 项未完成"," open")+' · '+(l._davAccount?esc(source(l)):lang("仅本机","On device"))+'</small></span>',"","pick",l.id)+ib("rename","menu",lang("重命名清单","Rename list"),l.id)+'</div>'+
        '<div class="line">'+(conflicts?btn("conflicts",conflicts+lang(" 个冲突"," conflicts"),"","danger",l.id):'<small>'+esc(l.synced?new Date(l.synced).toLocaleString(zh?"zh-CN":"en-US"):lang("未同步","Not synced"))+'</small>')+
        syncButton(l)+'</div></div>';
    }).join("")+alertNote(lang("点「连接」选择滴答清单、WebDAV 专用目录或 CalDAV 任务日历。每份清单单独绑定，手动同步。","Tap Connect to choose a Dida365 list, WebDAV folder or CalDAV task calendar. Sync each list manually."));
}
function render(reset=false){
  dragSwitch=null;
  const monthly=tab==="calendar"&&search===null&&calendarMode()!=="week";
  const position=!reset&&monthly?monthGrid?.getPosition():null;
  clearTimeout(monthGrid?.timer);
  monthGrid?.disconnect?.();
  monthGrid=null;
  page.classList.toggle("scroll-calendar",monthly);
  document.documentElement.lang=zh?"zh-CN":"en";
  document.documentElement.dataset.theme=state.theme;
  $("#bar").innerHTML='<span class="brand">'+mark+'KotaraCal</span>'+(!native?'<small class="demo">'+lang("演示","Demo")+'</small>':"")+
    '<div class="tools right">'+ib("search","search",lang("搜索","Search"))+ib("settings","menu",lang("设置","Settings"))+'</div>';
  $("#nav").innerHTML=[["agenda",lang("日程","Agenda")],["calendar",lang("日历","Calendar")],["lists",lang("清单","Lists")]]
    .map(([id,name])=>btn("tab",icon(id)+name,"",tab===id&&search===null?"chosen":"",id)).join("")+
    btn("new",icon("plus"),lang("新建任务","Add task"),"create");
  const rows=[];
  for(const l of state.lists) for(const r of l.tasks)if(!r.deleted&&(!filter||filter===l.id||search!==null))rows.push([l,r]);
  const today=T.day();
  rows.sort((a,b)=>(T.dateOf(a[1])||"~").localeCompare(T.dateOf(b[1])||"~")||b[1].task.priority-a[1].task.priority);
  const active=rows.filter(([,r])=>T.open(r));
  const completed=rows.filter(([,r])=>!T.open(r));
  const calendarRows=calendarDone()?rows:active;
  let content="";
  if(search!==null){
    content='<div class="line search"><input id="query" placeholder="'+lang("搜索标题、正文、标签和检查项","Search tasks, notes, tags, checklist")+'" value="'+esc(search)+'">'+ib("leaveSearch","close",lang("退出搜索","End search"))+'</div><div id="results"></div>';
  }else if(tab==="lists"&&!filter) content=listCards();
  else if(tab==="lists") {
    const l=listBy(filter);
    content='<div class="line">'+ib("allLists","back",lang("返回清单","Back to lists"))+'<h2>'+esc(l.name)+(l._davAccount?'<small class="source">'+esc(source(l))+'</small>':"")+'</h2>'+syncButton(l)+'</div>';
    content+=group(lang("全部任务","All tasks"),T.tree(l.tasks.filter(r=>!r.deleted)).map(([r,d])=>[l,r,d]),true)||empty(lang("清单里还没有任务","No tasks in this list"));
  }else if(tab==="calendar"){
    content=calendar(calendarRows);
    if(!monthly)content+=group(displayDate(focus,{weekday:"short",month:"short",day:"numeric"}),calendarRows.filter(([,r])=>T.scheduled(r,focus)),false,focus)||empty(emptyDay());
  }else{
    const now=rows.filter(([,r])=>T.scheduled(r,today));
    const bands=[
      ["open",lang("今日","Today")],["next",lang("接下来","Upcoming")],["later",lang("无日期","Undated")],["done",lang("已完成","Done")]
    ];
    content=heading(today,now)+'<div class="switch">'+bands.map(([id,label])=>btn("mode",label,"",mode===id?"active":"",id)).join("")+'</div>';
    let groups="";
    if(mode==="open"){
      groups=group(lang("已逾期","Overdue"),active.filter(([,r])=>T.dateOf(r)&&T.lastDay(r)<today),true)+
        group(lang("今天","Today"),now.filter(([,r])=>T.open(r)),false,today)+
        group(lang("今日已完成","Completed for today"),now.filter(([,r])=>!T.open(r)),false,today);
    }else if(mode==="done")groups=group(lang("已完成或取消","Completed or cancelled"),completed,true);
    else if(mode==="later")groups=group(lang("未安排日期","No date"),active.filter(([,r])=>!T.dateOf(r)));
    else groups=group(lang("未来安排","Upcoming tasks"),active.filter(([,r])=>(r.task.startDate||T.dateOf(r)).slice(0,10)>today),true);
    content+=groups||empty(lang("这里还没有任务","No tasks here"));
  }
  page.innerHTML=content;
  if(monthly)mountMonth(calendarRows,position);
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
  return '<div class="line item" data-id="'+esc(i.id)+'"><label><input type="checkbox" aria-label="'+lang("完成","Done")+'" '+(i.status?"checked":"")+'></label>'+
    '<input type="text" enterkeyhint="next" aria-label="'+lang("检查项","Checklist item")+'" placeholder="'+lang("输入检查项","Checklist item")+'" value="'+esc(i.title)+'">'+
    ib("rmItem","close",lang("移除检查项","Remove item"))+'</div>';
}
function reflectDate(){
  const date=$("#due").value;
  for(const b of sheet.querySelectorAll("[data-act=setDate]")){
    if(b.dataset.key)b.setAttribute("aria-pressed",String(b.dataset.key===date));
  }
}
function editor(key,parent){
  const [l,r]=key?pair(key):parent?pair(parent):[listBy(filter)||state.lists[0]];
  const current=key?r:null;
  if(current&&"_davRemote" in current)return conflicts(l.id);
  const def=tab==="calendar"?focus:tab==="agenda"&&mode==="later"?"":tab==="agenda"&&mode==="next"?T.add(T.day(),1):T.day();
  const t=current?current.task:T.doc("",def).task;
  const p=parent?r:l.tasks.find(a=>a.uid===current?.parentUid&&!a.deleted);
  const date=(kind,name,d)=>'<div class="time">'+field(name,input(kind,d.slice(0,10),"date"))+
    field(lang("时间","Time"),'<input id="'+kind+'Time" type="time" aria-label="'+(kind==="due"?lang("截止时间","Due time"):lang("开始时间","Start time"))+'" value="'+esc(d.slice(11))+'">')+'</div>';
  const select=(symbol,markup,locked=false)=>'<span class="edit-select">'+icon(symbol)+markup+(locked?"":icon("editChevron"))+'</span>';
  const locked=!!(current||parent);
  const inner=(p?alertNote(lang("上级任务 · ","Parent · ")+p.task.title):"")+
    '<div class="edit-copy"><input id="taskTitle" class="headline" aria-label="'+lang("任务标题","Title")+'" aria-required="true" enterkeyhint="next" placeholder="'+lang("想完成什么？","What needs doing?")+'" value="'+esc(t.title)+'">'+
    '<textarea id="content" rows="2" aria-label="'+lang("任务说明","Task notes")+'" placeholder="'+lang("补充说明或 Markdown 笔记","Notes or Markdown")+'">'+esc(t.content)+'</textarea></div>'+
    '<div class="twocol">'+field(lang("清单","List"),select("lists",'<select id="list" '+(locked?"disabled":"")+'>'+state.lists.map(a=>option(a.id,a.name,l.id)).join("")+'</select>',locked))+
    field(lang("优先级","Priority"),select("editFlag",'<select id="priority">'+[0,1,3,5].map((v,i)=>option(v,(zh?["普通","低","中","高"]:["Normal","Low","Medium","High"])[i],t.priority)).join("")+'</select>'))+'</div>'+
    '<div class="edit-dates">'+date("due",lang("截止日期","Due date"),t.isAllDay&&t.dueDate?T.lastDay({task:t}):t.dueDate)+
    '<div class="line shortcuts">'+btn("setDate",lang("今天","Today"),"","soft",T.day())+btn("setDate",lang("明天","Tomorrow"),"","soft",T.add(T.day(),1))+btn("setDate",lang("清除日期","No date"))+'</div>'+
    '<details id="startBox" '+(t.startDate?"open":"")+'><summary>'+icon("calendar")+lang("设置开始日期","Start date")+icon("editChevron")+'</summary>'+date("start",lang("开始日期","Start date"),t.startDate)+'</details>'+
    (native?'<label class="reminder">'+icon("bell")+'<span>'+lang("本机提醒","Device reminder")+'<small>'+lang("未指定时间时于 09:00 提醒","09:00 for all-day tasks")+'</small></span><input id="remind" type="checkbox" role="switch" '+(current?.remind?"checked":"")+'></label>':"")+'</div>'+
    field(lang("标签","Tags"),'<span class="edit-tags">'+icon("editTag")+'<input id="tags" type="text" placeholder="'+lang("多个标签用逗号分隔","Separate tags with commas")+'" value="'+esc(t.tags.join(", "))+'"></span>')+
    (t.repeatFlag?alertNote(isDida(l)?repeatHelp():lang("保留已有重复规则，手机端不生成下一次任务。","Repeat rule retained. This device does not generate occurrences.")):"")+
    '<div class="edit-items"><div id="items">'+(t.items||[]).map(checkItem).join("")+'</div>'+btn("addItem",icon("plus")+lang("添加检查项","Add checklist item"))+'</div>';
  modal(current?lang("编辑任务","Edit task"):parent?lang("新建子任务","New subtask"):lang("新建任务","New task"),inner,
    (current?ib("delete","trash",lang("删除任务","Delete task"),key)+btn("child",icon("sub")+lang("子任务","Subtask"),"","soft",key):"")+
    primary("saveTask",icon("check")+lang("保存","Save"),key||""),"editor");
  sheet.querySelector("section").classList.add("task-editor");
  sheet.dataset.parent=parent||"";
  const priority=$("#priority");
  const reflectPriority=()=>{priority.parentElement.dataset.priority=priority.value;};
  priority.addEventListener("input",reflectPriority);
  priority.addEventListener("change",reflectPriority);
  reflectPriority();
  $("#due").addEventListener("input",reflectDate);
  reflectDate();
  $("#taskTitle").addEventListener("keydown",e=>{
    if(e.key==="Enter"&&!e.isComposing){e.preventDefault();$("#content").focus();}
  });
  $("#items").addEventListener("keydown",e=>{
    if(e.key!=="Enter"||e.isComposing||e.target.type!=="text")return;
    e.preventDefault();
    const next=e.target.closest(".item").nextElementSibling;
    if(next)next.querySelector("input[type=text]").focus();
    else if(e.target.value.trim())sheet.querySelector("[data-act=addItem]").click();
  });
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
  const previousItems=new Map((record.task.items||[]).map(item=>[item.id,item]));
  const items=Array.from(sheet.querySelectorAll(".item")).map(el=>{
    const id=el.dataset.id,prior=previousItems.get(id),text=el.querySelector('[type=text]').value;
    return {...prior,id,title:prior?.title===text?text:text.trim(),status:el.querySelector('[type=checkbox]').checked?1:0};
  }).filter(x=>x.title);
  const task={...record.task,title:name,content:$("#content").value,priority:+$("#priority").value,startDate:start,dueDate:due,
    isAllDay:!start&&!due&&!record.task.startDate&&!record.task.dueDate?record.task.isAllDay:(start||due).length<=10,tags};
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
    if(tab==="lists"&&!filter)filter=id;
    if(tab==="agenda") mode=!(due||start)?"later":(start||due).slice(0,10)>T.day()?"next":"open";
  }
  const jump=tab==="calendar"&&search===null&&!!(due||start)&&!T.scheduled({task},focus);
  if(jump)focus=T.lastDay({task});
  render(jump);
  if(remind)native.notifications();
  toast(lang("已保存到「","Saved to “")+listBy(id).name+(zh?"」":"”"));
}
function del(key){
  const [l,r]=pair(key),n=T.family(l.tasks,r.uid).size-1;
  // Keep the live form (including input values and its scroll offset) until
  // deletion succeeds. Cancel, tapping outside and Android Back all restore it.
  pendingEditor={form:sheet.querySelector(".task-editor"),dirty,offset:sheet.querySelector(".fields").scrollTop};
  modal(lang("移到回收站？","Move to trash?"),'<b>'+esc(r.task.title)+'</b>'+
    alertNote((n?lang("包含 "+n+" 个子任务。","Includes "+n+" subtasks. "):"")+
      (isDida(l)?lang("滴答可能同时删除手机上未显示的旧子任务，请先在滴答核对。","Check Dida365 first. Deleting a parent can also remove older subtasks not shown here. "):"")+
      (l._davAccount?lang("下次同步将删除服务器对应任务。同步前可以还原。","Next sync will delete these from the server. Restore before syncing."):lang("可以在设置的回收站恢复。","Restore in Settings → Trash."))),
    btn("close",lang("取消","Cancel"))+btn("remove",lang("移到回收站","Move to trash"),"","danger",key));
}
function listForm(id){
  modal(id?lang("重命名清单","Rename list"):lang("新建清单","New list"),field(lang("名称","Name"),input("listName",id?listBy(id).name:""))+
    alertNote(lang("名称仅在此设备显示。","List names stay on this device.")),primary("saveList",lang("保存","Save"),id),"editor");
  $("#listName").focus();
}
function settings(){
  const group=(name,body)=>'<div class="pref-group"><h3>'+name+'</h3>'+body+'</div>';
  const system=lang("跟随系统","System");
  const choose=(id,label,options)=>field(label,'<select id="'+id+'" aria-describedby="'+id+'-error">'+
    options.map(([value,text])=>option(value,text,state[id])).join("")+'</select>'+
    '<small class="pref-error" role="alert" id="'+id+'-error" hidden></small>');
  const ui=group(lang("界面","Interface"),'<div class="pref-pair">'+
    choose("locale",lang("语言","Language"),[["",system],["zh","简体中文"],["en","English"]])+
    choose("theme",lang("外观","Appearance"),[["auto",system],["light",lang("浅色","Light")],["dark",lang("深色","Dark")],["silver",lang("银灰","Silver")]])+
    '</div>'+alertNote(lang("语言和外观自动保存在本机。","Language and appearance save automatically on this device.")));
  const local=group(lang("本机数据","Local data"),alertNote(native?
    lang("任务保存在应用私有目录，可离线使用。未排期的待办在「日程 → 无日期」。提醒使用本机时间，省电设置可能延迟通知。","Tasks are stored privately on this device and work offline. Find unscheduled tasks in Agenda → Undated. Battery settings may delay local reminders."):
    lang("本页使用虚构数据，在当前浏览器中保留更改。同步和通知仅在 Android 客户端可用。","Fictional data. Changes stay in this browser. Sync and notifications require the Android app."))+
    btn("trash",icon("trash")+lang("回收站","Trash"),"","soft"));
  const connections=native?group(lang("清单与同步","Lists and sync"),alertNote(lang(
    "在「清单」中连接滴答清单、WebDAV 专用目录或支持 VTODO 的 CalDAV 任务日历。手机端按清单手动同步，每次都需确认。任务描述和检查项在服务器上可读，请先备份。",
    "In Lists, connect Dida365, a WebDAV folder or a VTODO calendar on CalDAV. You start and confirm each sync for one list. Back up first. Descriptions and checklists are readable on the server."))+
    btn("manageLists",icon("lists")+lang("管理清单","Manage lists"),"","soft")):"";
  const about=group("KotaraCal · 0.4.0",
    alertNote(lang("KotaraCal 独立开发，与滴答清单官方无隶属或合作关系。权利问题可在发布仓库 Issues 或发布平台反馈，请勿公开口令或账号资料。核实后将及时更正、替换或移除相关内容。","KotaraCal is independent and unaffiliated with Dida365. Report rights concerns to the publishing platform or repository. Keep tokens and account details private. Confirmed issues will be corrected or removed."))+
    (native?btn("license",lang("开源许可","License"),"","soft"):btn("reset",lang("重置演示","Reset demo"),"","soft")));
  modal(lang("设置","Settings"),ui+connections+local+about,"","preferences");
  for(const id of ["locale","theme"]){
    const input=$("#"+id),error=$("#"+id+"-error");
    input.onchange=()=>{
      const value=input.value;
      if(!update(s=>{s[id]=value;})){
        input.value=state[id];
        input.setAttribute("aria-invalid","true");
        error.textContent=lang("保存失败，已恢复原设置。","Save failed. Previous setting restored.");
        error.hidden=false;
        return;
      }
      input.removeAttribute("aria-invalid");
      error.hidden=true;
      if(id==="theme"){
        document.documentElement.dataset.theme=value;
        return;
      }
      const offset=$("#sheet .fields").scrollTop;
      render();
      settings();
      $("#locale").focus();
      $("#sheet .fields").scrollTop=offset;
    };
  }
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
  // Resolve a missing child before its parent. The native side repeats this
  // check before removing any local row.
  const pendingParents=new Set(pending.map(x=>x.parentUid).filter(Boolean));
  const r=pending.find(x=>x._davRemote||!pendingParents.has(x.uid))||pending[0];
  if(!r){ close();render();return toast(lang("选择已保存，请再次同步","Choices saved. Sync again.")); }
  const uncertain=isDida(l)&&r._didaUncertain, moved=isDida(l)&&r._didaMoved;
  const children=isDida(l)&&!r._davRemote&&l.tasks.some(c=>c.parentUid===r.uid);
  const blocked=children&&pendingParents.has(r.uid);
  const remote=uncertain?lang("放弃本机草稿","Discard draft"):moved?lang("仅移除本机记录","Remove local copy"):lang("保留服务器","Keep server");
  const local=uncertain?lang("允许重试","Allow retry"):lang("保留本机","Keep device");
  const details=row=>!row||row.deleted?lang("已删除","Deleted"):
    '<b>'+esc(row.task.title)+'</b><pre>'+esc(row.task.content)+'</pre><small>'+esc(row.task.isAllDay?T.lastDay(row):T.dateOf(row))+'</small><details><summary>'+lang("全部字段","All fields")+'</summary><pre>'+esc(JSON.stringify({parentUid:row.parentUid,task:row.task},null,2))+'</pre></details>';
  const server=uncertain?alertNote(lang("创建结果未知。请先到滴答清单核对。已创建时放弃本机草稿，再同步取回任务。只有确认未创建后才可允许重试，否则可能重复。",
    "Creation was not confirmed. Check Dida365 first. If the task exists, discard the draft and sync to download it. Only allow a retry if it is missing to avoid duplicates."))+
    '<label class="verify-dida"><input type="checkbox" id="checkedDida">'+lang("我已在滴答清单核对过","I checked Dida365")+'</label>':
    moved?alertNote(lang("任务已移出此清单。保留本机会在下次同步时于原清单新建副本，移除本机记录不会删除已移动的任务。",
      "The task moved out of this list. Keeping it on this device creates a copy in the original list on the next sync. Removing the local copy leaves the moved task intact.")):
    details(r._davRemote)+alertNote(lang("未选版本将被舍弃。选择后需再次同步。","The other version is discarded. Sync again to apply."));
  modal(lang("选择保留的版本","Resolve changes"),alertNote((l._davAccount?source(l)+" · ":"")+l.name)+'<h3>'+lang("本机","Device")+'</h3>'+details(r)+'<h3>'+lang("服务器","Server")+'</h3>'+server+
    (blocked?alertNote(lang("请先解决子任务冲突。","Resolve subtask conflicts first.")):children?
      '<label class="verify-dida"><input type="checkbox" id="promoteDida">'+lang("移除本机父任务时，保留直属子任务并将其提升到顶层。","When removing this parent, keep its direct subtasks as top-level tasks.")+'</label>':""),
    btn("remote",remote,"","soft",title(l,r))+primary("local",local,title(l,r)),"conflict-review");
  const enable=()=>{
    const waiting=uncertain&&!$("#checkedDida").checked;
    sheet.querySelector("[data-act=remote]").disabled=!!(waiting||blocked||(children&&!$("#promoteDida").checked));
    sheet.querySelector("[data-act=local]").disabled=!!waiting;
  };
  if(uncertain)$("#checkedDida").onchange=enable;
  if(children&&!blocked)$("#promoteDida").onchange=enable;
  enable();
}
let syncingId="";
function sync(id){
  if(!native)return toast(lang("请在安卓客户端使用滴答清单、WebDAV 或 CalDAV","Use Dida365, WebDAV or CalDAV in the Android app"));
  const l=listBy(id);
  if(l.tasks.some(r=>"_davRemote" in r))return conflicts(id);
  busy=true;
  syncingId=id;
  modal(l.name,alertNote(l._davAccount?lang("正在准备 "+source(l)+" 同步…","Preparing "+source(l)+" sync…"):
    lang("请选择滴答清单、WebDAV 或 CalDAV。","Choose Dida365, WebDAV or CalDAV in the connection dialog.")));
  native.sync(id);
}
window.syncStarted=()=>modal(lang("同步清单","Sync list"),alertNote(lang("正在核对并同步任务，请保持应用开启…","Checking and syncing tasks. Keep the app open…")));
window.onSync=code=>{
  const id=syncingId;
  syncingId="";
  busy=false;close(true);
  if(!read())return;
  render();
  const messages={
    OK:lang("同步完成","Sync complete"), DAV_ACCOUNT:lang("请使用原同步方式、地址和账号，或新建清单。","Use the original service, address and account or create a new list."),
    DAV_ADDRESS:lang("请使用任务日历或专用目录的 HTTPS 直链","Use a direct HTTPS task calendar or folder URL"),
    DAV_BUSY:lang("仍在同步，请稍后重试。","Sync is still running. Try again later."),
    DAV_LOGIN_UNSAVED:lang("同步完成，凭据未能保存。","Synced. Could not remember login."),
    DIDA_TOKEN:lang("个人 API 口令无效或已过期，请在滴答清单网页版核对。","Invalid or expired personal API token. Check the Dida365 web app."),
    DIDA_ACCOUNT:lang("请使用原滴答账号和口令。更换账号请新建清单。","Use the original Dida365 account and token. Create another list to switch accounts."),
    DIDA_DUPLICATE:lang("该滴答清单已绑定，请在对应的本机清单上同步。","This Dida365 list is already linked. Sync its existing local list."),
    DIDA_UNCERTAIN:lang("创建结果未知，已暂停重试。请在滴答核对后处理清单冲突。","Creation was not confirmed. Retries paused. Check Dida365 before resolving the conflict."),
    DIDA_PROJECT:lang("找不到已绑定的滴答清单，请核对清单和访问权限。","Dida365 list unavailable. Check the list and its access settings."),
    DIDA_REPEAT:repeatHelp(),
    DIDA_MOVED:lang("任务已移出这份滴答清单，请核对后处理冲突。","A task moved out of this Dida365 list. Review the conflict."),
    DIDA_HISTORY:lang("未能完整读取滴答清单的完成记录，请稍后重试。","Could not read the full Dida365 completion history. Try again later."),
    DAV_ETAG:lang("服务器缺少强 ETag，已暂停","Strong ETag required"),
    DAV_HIERARCHY:lang("父子任务关系有冲突，请核对数据","Check for missing parents or cycles"),
    DAV_TASK:lang("任务格式异常，请检查任务内容。","Check the task format."),
    CAL_TASK:lang("存在无法安全处理的 CalDAV 任务，请检查格式、时区和重复规则。","Unsupported CalDAV task. Check its format, time zone and recurrence rules."),
    DAV_LIST:lang("无法读取完整清单，请检查服务类型和地址。","Incomplete list. Check the service type and URL."),
    DAV_CHANGED:lang("同步时数据发生变化，请重新同步","Data changed. Sync again."),
    DAV_SIZE:lang("清单或文件过大","List or file too large"),
    DAV_NETWORK:lang("连接失败，请检查网络、地址和证书","Check connection, address and certificate"),
    DAV_HTTP_401:lang("请核对账号和应用专用密码","Check username and app password"),
    DAV_HTTP_403:lang("请检查清单的读写权限和任务类型。","Check list permissions and supported task types."),
    DAV_HTTP_404:lang("找不到清单，请检查完整地址。","List not found. Check the full URL."),
    DAV_HTTP_405:lang("请检查同步方式和地址。CalDAV 需要支持 VTODO 的任务日历。","Check the service and URL. CalDAV needs a calendar with VTODO support."),
    DAV_SAVE:lang("设备未能保存结果，请重新打开应用核对。","Could not save changes. Reopen the app to review them.")
  };
  if(code==="CANCEL")return;
  if((code==="OK"||code==="DAV_LOGIN_UNSAVED")&&listBy(id)?.tasks.some(r=>"_davRemote" in r)){
    tab="lists";filter="";render();toast(lang("请在清单中处理冲突","Review conflicts under Lists"));return;
  }
  toast(messages[code]||lang("同步失败，未确认的修改可重试。","Sync failed. Retry pending changes.")+(/^DAV_HTTP_\d{3}$/.test(code)?" HTTP "+code.slice(-3):""));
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
function setCalendarSwitch(button,on){
  const action=button.dataset.act;
  if((action==="flow"?continuousMonth():calendarDone())===on)return;
  const focused=button===document.activeElement;
  if(!update(s=>{
    if(action==="flow"){
      s.calendarMode=on?"scroll":"month";
      s.continuous=on;
    }else s.calendarDone=on;
  }))return;
  // A filter change keeps the same week and fractional scroll offset.
  render(action==="flow");
  if(focused)page.querySelector('[data-act="'+action+'"]')?.focus({preventScroll:true});
}
// A horizontal swipe sets a direction. Swiping toward the current state does
// not toggle it, and the WebView's compatibility click must not toggle twice.
let dragSwitch,skipTap=false;
page.addEventListener("pointerdown",e=>{
  if(e.button!==0||dragSwitch)return;
  skipTap=false;
  const button=e.target.closest(".cal-switch");
  if(!button||busy||!sheet.hidden)return;
  dragSwitch={button,id:e.pointerId,x:e.clientX};
  button.setPointerCapture?.(e.pointerId);
});
page.addEventListener("pointermove",e=>{
  if(!dragSwitch||dragSwitch.id!==e.pointerId)return;
  const delta=e.clientX-dragSwitch.x;
  if(Math.abs(delta)>=8){
    skipTap=true;
    dragSwitch.button.dataset.preview=String(delta>0);
  }else delete dragSwitch.button.dataset.preview;
});
function endSwitch(e){
  if(!dragSwitch||dragSwitch.id!==e.pointerId)return;
  const {button,x}=dragSwitch;
  dragSwitch=null;
  delete button.dataset.preview;
  if(e.type==="pointerup"&&Math.abs(e.clientX-x)>=8&&button.isConnected&&!busy&&sheet.hidden){
    skipTap=true;
    setCalendarSwitch(button,e.clientX>x);
  }
}
for(const event of ["pointerup","pointercancel","lostpointercapture"])page.addEventListener(event,endSwitch);
page.addEventListener("click",e=>{
  if(skipTap&&e.detail>0){
    e.preventDefault();
    e.stopPropagation();
  }
  skipTap=false;
},true);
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
    case "flow":case "showDone":return setCalendarSwitch(b,b.getAttribute("aria-checked")!=="true");
    case "view":{
      const continuous=continuousMonth();
      const view=key==="week"?"week":continuous?"scroll":"month";
      if(view===calendarMode()||!update(s=>{s.calendarMode=view;s.continuous=continuous;}))return;
      break;
    }
    case "day":focus=key;break;
    case "openDay":return showCalendarDay(key);
    case "today":focus=T.day();break;
    case "prev":case "next":{
      const d=act==="next"?1:-1;
      focus=calendarMode()==="week"?T.add(focus,d*7):T.add(focus,0,d);
      break;
    }
    case "search": search="";render(true);$("#query").focus();return;
    case "leaveSearch":search=null;break;
    case "new":return editor();
    case "edit":{
      const cell=b.closest(".date-cell");
      if(cell&&monthGrid)monthGrid.select(cell.dataset.date);
      return editor(key);
    }
    case "child":if(editing&&dirty)return toast(lang("请先保存修改","Save your changes first"));return editor("",key);
    case "addItem":dirty=true;$("#items").insertAdjacentHTML("beforeend",checkItem({id:T.uid(),title:""}));return $("#items .item:last-child input[type=text]").focus();
    case "rmItem":dirty=true;return b.closest(".item").remove();
    case "setDate":dirty=true;$("#due").value=key;if(!key)for(const p of ["dueTime","start","startTime"])$("#"+p).value="";return reflectDate();
    case "saveTask":return saveTask(key);
    case "delete":return del(key);
    case "remove":if(update(s=>{const [l,r]=pair(key,s);T.remove(l,r.uid);})){close(true);render();}return;
    case "toggle":{
      const [list,record]=pair(key);
      if("_davRemote" in record)return conflicts(list.id);
      if(isDida(list)&&record.task.repeatFlag)return toast(repeatHelp());
      const openDay=$("#sheet .calendar-day .fields");
      const offset=openDay?.scrollTop;
      if(!update(s=>{const t=pair(key,s)[1].task;t.status=t.status===0?2:0;}))return;
      render();
      if(openDay&&monthGrid){
        showCalendarDay(focus);
        $("#sheet .fields").scrollTop=offset;
      }
      return;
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
    case "manageLists":close();tab="lists";search=null;filter="";break;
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
page.addEventListener("touchstart",e=>{
  gesture=e.touches.length===1&&!e.target.closest(".cal-controls")&&e.target.closest(".calendar,.paged")?e.touches[0]:null;
},{passive:true});
page.addEventListener("touchcancel",()=>{gesture=null;});
page.addEventListener("touchend",e=>{
  if(!gesture)return;
  const x=e.changedTouches[0].clientX-gesture.clientX,y=e.changedTouches[0].clientY-gesture.clientY;
  gesture=null;
  if(Math.abs(x)>55&&Math.abs(y)<40&&sheet.hidden){
    // Do not let the WebView deliver a tap to a task after a swipe.
    if(e.cancelable)e.preventDefault();
    page.querySelector(x<0?"[data-act=next]":"[data-act=prev]")?.click();
  }
},{passive:false});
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
