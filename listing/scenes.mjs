// Screenshot fixtures for 0.10.0. The calendar, task popover, links,
// Markdown and settings are all rendered by the shipped plugin modules.
import { CalendarView } from "../src/calendar";
import { setLanguage, t } from "../src/i18n";
import { buildLinks } from "../src/note-links";
import { newNote, updateLinks } from "../src/notes-format";
import { localWorkspace } from "../src/local-workspace";
import { settings } from "../src/dialogs";
import { icon } from "../preview/icons";
import { parse } from "yaml";

const $ = s => document.querySelector(s);
const {lang, scene} = document.body.dataset;
setLanguage(lang);
const mobile = innerWidth < 600;
const index = Number(scene);
const titles = [
  [t("把一个月的安排铺开看", "Plan the month at a glance"), t("双击空白日期新建任务，拖动任务就能改期。", "Double-click an empty date to add a task. Drag it to reschedule.")],
  [t("把读书会拆成几件小事", "Give each step a place"), t("子任务能单独排期，随手要做的小事用检查项记下来。", "Schedule subtasks separately and tick off the little things on a checklist.")],
  [t("从一条任务打开讨论提纲", "Link your tasks and notes"), t("双击任务打开 Markdown 笔记，父子任务的笔记自动互链。", "Double-click a task to open its note. Follow links to parent and child notes.")],
  [t("在周历上灵活改期", "Find a better day"), t("点击日期快速改期，上下滚动就能查看前后几周。", "Pick a new date in task details. Scroll across weeks without changing views.")],
  [t("自己选择同步到哪里", "Choose where tasks sync"), t("本地清单留在笔记库。按需连接滴答清单、CalDAV 或 WebDAV。", "Keep local lists in your vault. Connect Dida365, CalDAV or WebDAV when needed.")],
];
$("h1").textContent = titles[index][0];
$(".caption").textContent = titles[index][1];
if(mobile) {
  if(index===0) $(".caption").textContent=t("点日期查看当天任务，点加号新建。","Tap a date to see the day’s tasks. Tap + to add one.");
  if(index===2) $(".caption").textContent=t("关联的 Markdown 笔记会自动添加父子任务双链。","Follow links between parent and child task notes.");
}
$(".number").textContent = "0"+(index+1)+"  /  05";
const lists = [
  ["read","读书会","Book club","#8455d8"],["studio","工作室","Studio","#467be7"],
  ["life","日常","Personal","#099782"],["trip","短途旅行","Weekends","#dc8529"],
].map(([id,zh,en,color])=>({id:"local:"+id,name:t(zh,en),color}));
const tasks = [];
function task(list, day, zh, en, more = {}) {
  const startDate = day ? "2027-03-"+day : "";
  const item = { id: "local-example-"+(tasks.length+1), projectId:"local:"+list,
    title:t(zh,en),content:"",startDate,dueDate:"",isAllDay:!startDate.includes("T"),
    timeZone:"Asia/Shanghai",tags:[],priority:0,status:0,repeatFlag:"",...more };
  tasks.push(item);
  return item;
}
const club = task("read","19T19:30","周五读书会","Friday book club",{
  tags:[t("三月","March")],priority:3,
  content:t("每人选一段喜欢的文字。\n轮流读给大家听，说说为什么选它。","Bring a favorite passage.\nRead it aloud and share why you chose it."),
  items:[{id:"copies",title:t("打印书签","Print bookmarks"),status:1},{id:"tea",title:t("带上茶和杯子","Bring tea and cups"),status:0}],
});
const book=task("read","15","选一本书","Choose a book",{parentId:club.id,status:2});
const room=task("read","17","预订阅览室","Book the room",{parentId:club.id});
const prompts=task("read","","准备讨论题","Write prompts",{parentId:club.id,content:t("哪一段改变了你对主角的看法？","Which passage changed your view of the main character?")});
task("read","","选一段开场朗读","Pick an opening passage",{parentId:prompts.id});
for(const [day,zh,en] of [["05","读序章","Read the prologue"],["09","整理摘录","Sort quotes"],["12","书店选书","Bookshop"],["16T20:00","共读第三章","Chapter 3"],["22","整理书评","Reading notes"],["26","分享书单","Share book list"]]) task("read",day,zh,en);
for(const [day,zh,en] of [["01","月度计划","Plan March"],["03T10:00","设计评审","Review"],["08","案例整理","Case study"],["11","校对海报","Proof poster"],["15T10:00","本周计划","Planning"],["16","整理照片","Sort photos"],["17T14:00","访谈","Interview"],["18","交付初稿","First draft"],["19T09:00","周报","Report"],["23","更新作品集","Portfolio"],["25T15:00","拍摄","Photo shoot"],["29","备份素材","Archive photos"],["31","月末复盘","March review"]]) task("studio",day,zh,en);
for(const [day,zh,en] of [["02","慢跑","Go running"],["04","给绿植换盆","Repot plants"],["07","家庭午餐","Family lunch"],["10","领取快递","Pick up parcel"],["13","修自行车","Fix the bike"],["15T18:00","羽毛球","Badminton"],["17T08:00","晨跑","Run"],["18T16:00","取书签","Print shop"],["20","逛市集","Farmers’ market"],["24","还书","Return books"],["28","烘焙","Bake bread"],["30T19:00","游泳","Swim"]]) task("life",day,zh,en);
for(const [day,zh,en] of [["06","海边徒步","Coastal walk"],["14","公园野餐","Picnic"],["16","选骑行路线","Plan bike ride"],["18","查天气","Forecast"],["20","修整装备","Pack gear"],["21","沿湖骑行","Bike ride"],["27","周末露营","Camping"]]) task("trip",day,zh,en);
const family = [club,book,room,prompts];
for(const item of tasks) {
  if(item.startDate && item.startDate < "2027-03-16" && !["11","14"].includes(item.startDate.slice(8,10)))item.status=2;
}
const revise=tasks.find(r=>r.title===t("交付初稿","First draft"));
revise.dueDate="2027-03-19";
const links=buildLinks(family,new Map(family.map(r=>[r.id,"KotaraCal/"+r.title+".md"])));
const host = $("main");
const pane = host.createDiv("screen");
const noop=()=>{};
const actions=Object.fromEntries(["create","createProject","createChild","edit","editProject","open","description","remove","sync","settings","issues","toggle","toggleItem","move","quickEdit"].map(key=>[key,noop]));
function renderCalendar(mode) {
  const view=new CalendarView(pane,actions,icon);
  const shown=tasks.filter(item=>!["02","05","10","13","24","30"].includes(item.startDate.slice(8,10))||item===book);
  view.render({tasks:shown,projects:lists,appearance:{theme:["default","lagoon","default","midnight","silver"][index]},
    levels:index===2?3:1, continuous:index===3, linkedIds:family.map(r=>r.id), connected:false,
    pending:0,issues:0,error:"",lastSync:"",syncing:false});
  view.goTo(mode);
}
function notePreview(task, compact=false) {
  const source=updateLinks(newNote(task, "body"),task.id,links.get(task.id));
  const [,yaml,body]=source.split(/^(?:---)\n/m);
  const meta=parse(yaml);
  const article=$(".notes").createEl("article");
  const file=article.createDiv("file");
  icon(file,"file-text");
  file.append("KotaraCal / "+task.title+".md");
  article.createEl("h2",{text:task.title});
  for (const key of ["kotaracal-parent","kotaracal-children"]) {
    if (!meta[key]) continue;
    const props=article.createDiv("props");
    props.createEl("code",{text:key});
    const tags=props.createDiv("links");
    for(const ref of [meta[key]].flat())tags.createEl("span",{text:ref.split("|").at(-1).slice(0,-2)});
  }
  const text=article.createEl("p",{text:body});
  text.className=compact?"compact":"";
}
if (index===4) {
  const state=localWorkspace(undefined,true).state;
  state.syncMethod="dida";
  pane.classList.add("settings-host");
  pane.createEl("h2",{text:t("KotaraCal 设置","KotaraCal settings")});
  const content=pane.createDiv("preferences");
  settings(content,{state,connected:false,guide:noop,backgroundUrl:noop,hotkeys:noop,leftovers:noop},noop);
} else if(index===2) {
  if(!mobile){
    renderCalendar("lists");
    $(".dc-done input").click();
    const picker=$(".dc-picker select");
    picker.value="local:read";
    picker.dispatchEvent(new Event("change"));
  }else pane.remove();
  host.createDiv("notes");
  notePreview(club);notePreview(prompts,true);
} else {
  renderCalendar(index===3?"week":index===1&&mobile?"lists":"month");
  $(".dc-done input").click();
}
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
await frame();await frame();await frame();
if(index===1||index===3){
  const opener=$('[data-task="'+(index===1?club:revise).id+'"] .dc-open');
  if(!opener)throw Error("Missing demonstration task");
  opener.click();
  opener.blur();
  if(index===3){
    await frame();
    $(".dc-when").click();
    document.activeElement?.blur();
  }
}
await frame();await frame();
document.body.dataset.ready="true";
