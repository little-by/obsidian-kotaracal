/* Pure task operations. Each persisted task contains an interoperable v1 document.
   Local UI metadata lives beside the document, never in task. */
(function (root) {
  "use strict";
  function uid() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    return Array.from(bytes, (v, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0")).join("");
  }
  function day(d = new Date()) {
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
  }
  function add(key, days, months=0) {
    const d = new Date(key+"T12:00:00");
    if (months) { d.setDate(1); d.setMonth(d.getMonth()+months); }
    d.setDate(d.getDate()+days);
    return day(d);
  }
  function cells(key, week) {
    const first = week ? key : key.slice(0,7)+"-01";
    const start = add(first,-((new Date(first+"T12:00:00").getDay()+6)%7));
    const count = week ? 7 : Math.ceil((new Date(add(first,-1,1)+"T12:00:00").getDate() +
      ((new Date(first+"T12:00:00").getDay()+6)%7))/7)*7;
    return Array.from({length:count},(_,i)=>add(start,i));
  }
  const list = name => ({id:uid(),name,tasks:[]});
  function fresh(name) { return {version:1, lists:[list(name)], locale:"", theme:"auto"}; }
  function doc(title, date="", parentUid) {
    const task = {title,content:"",startDate:"",dueDate:date,isAllDay:date.length<=10,
      timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC",
      priority:0,tags:[],repeatFlag:"",status:0,items:[]};
    const record = {uid:uid(),schema:"kotaracal.task.v1",task};
    if(parentUid) record.parentUid=parentUid;
    return record;
  }
  const open = r => !r.deleted && r.task.status===0;
  const dateOf = r => r.task.dueDate||r.task.startDate||"";
  // The plugin uses exclusive end dates for all-day ranges and midnight boundaries.
  function lastDay(r) {
    const first=(r.task.startDate||dateOf(r)).slice(0,10), last=dateOf(r).slice(0,10);
    return last>first&&(r.task.isAllDay||dateOf(r).endsWith("T00:00"))?add(last,-1):last;
  }
  const scheduled = (r,key) => (r.task.startDate||dateOf(r)).slice(0,10)<=key && lastDay(r)>=key;
  function family(rows, id) {
    const result=new Set([id]), children=new Map();
    for(const r of rows) if(!r.deleted && r.parentUid) {
      if(!children.has(r.parentUid)) children.set(r.parentUid,[]);
      children.get(r.parentUid).push(r.uid);
    }
    for(const parent of result) for(const child of children.get(parent)||[]) result.add(child);
    return result;
  }
  function remove(list,id) {
    const ids=family(list.tasks,id);
    if(list.tasks.some(r=>ids.has(r.uid) && "_davRemote" in r)) throw new Error("conflict");
    for(const r of list.tasks) if(ids.has(r.uid)) {r.deleted=true;delete r.remind;}
    return ids.size;
  }
  function tree(rows) {
    const children=new Map(), byId=new Set(rows.map(r=>r.uid)), result=[], seen=new Set();
    for(const r of rows) {
      const p=byId.has(r.parentUid)?r.parentUid:"";
      if(!children.has(p)) children.set(p,[]);
      children.get(p).push(r);
    }
    const stack=(children.get("")||[]).slice().reverse().map(r=>[r,0]);
    while(stack.length) {
      const [r,depth]=stack.pop();
      if(seen.has(r.uid)) continue;
      seen.add(r.uid);
      result.push([r,depth]);
      const kids=children.get(r.uid)||[];
      for(let i=kids.length-1;i>=0;i--) stack.push([kids[i],depth+1]);
    }
    for(const r of rows) if(!seen.has(r.uid)) result.push([r,0]);
    return result;
  }
  function sample(zh) {
    const s=fresh(zh?"个人计划":"Personal"), l=list(zh?"工作室":"Studio");
    s.lists.push(l);
    const today=day();
    function addTask(target,cn,en,offset,time,priority=0,parent) {
      const r=doc(zh?cn:en,add(today,offset)+(time?"T"+time:""),parent);
      r.task.priority=priority;
      target.tasks.push(r); return r;
    }
    const r=addTask(l,"确认首期访谈提纲","Finalize interview notes",0,"10:30",5);
    r.task.tags=[zh?"播客":"Podcast"];
    r.task.content=zh?"给嘉宾留出自由分享的时间。":"Leave time for a closing story.";
    r.task.items=[{id:uid(),title:zh?"开场":"Opening",status:1},{id:uid(),title:zh?"快问快答":"Quick questions",status:0}];
    addTask(s.lists[0],"取回冲洗的胶卷","Collect the film rolls",0,"15:00",3);
    addTask(s.lists[0],"河边慢跑 3 公里","Run by the river",0,"18:30");
    addTask(l,"整理录音素材","Sort recordings",0,"09:00").task.status=2;
    const p=addTask(s.lists[0],"周末露营","Weekend camping",2,"",1);
    addTask(s.lists[0],"借一顶帐篷","Borrow a tent",1,"",0,p.uid);
    addTask(l,"发布访谈预告","Post the trailer",5,"",3);
    // Populate the adjacent weeks in the offline demo only.
    addTask(l,"确认选题","Choose topic",-5,"10:00",0).task.status=2;
    addTask(s.lists[0],"还书","Return books",-3,"",1).task.status=2;
    addTask(l,"试音","Mic check",1,"11:00",1);
    addTask(s.lists[0],"挑选照片","Pick photos",3,"",0);
    addTask(l,"录制访谈","Interview",4,"14:30",5);
    addTask(s.lists[0],"羽毛球","Badminton",6,"18:30",1);
    addTask(s.lists[0],"读书会","Book club",8,"15:30",3);
    addTask(l,"校对字幕","Check captions",8,"",0);
    addTask(l,"月度回顾","Monthly review",12,"10:30",5);
    addTask(s.lists[0],"散步","Go for a walk",14,"",1);
    return s;
  }
  root.Tasks={uid,day,add,cells,list,fresh,doc,open,dateOf,lastDay,scheduled,family,remove,tree,sample};
})(globalThis);
