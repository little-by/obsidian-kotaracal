import { isEnglish, locale, setLanguage, t as tr } from "../src/i18n";
import { CalendarView } from "../src/calendar";
import { addDays, localDay, monthDays, taskSpan } from "../src/calendar-dates";
import { reschedule } from "../src/merge";
import { subtree } from "../src/hierarchy";
import { newNote, readNote, updateNote, updateLinks } from "../src/notes-format";
import { buildLinks } from "../src/note-links";
import { projectForm } from "../src/project-form";
import { applyTheme, isBackgroundFile, themeNames, type ThemeOptions } from "../src/themes";
import type { Task } from "../src/model";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const preference = location.hash.slice(1);
setLanguage(preference === "zh" || preference === "en" ? preference : "auto", navigator.language);
document.documentElement.lang = locale();
if (isEnglish()) {
  // Translate only the label text, leaving child inputs and selects intact.
  for (const element of document.querySelectorAll<HTMLElement>("[data-en]")) {
    const label = [...element.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    if (label) label.textContent = element.dataset.en!;
  }
  for (const attr of ["title", "placeholder", "aria-label"]) {
    for (const element of document.querySelectorAll("[data-en-" + attr + "]")) {
      element.setAttribute(attr, element.getAttribute("data-en-" + attr)!);
    }
  }
}
const language = $(".language");
language.textContent = tr("English", "简体中文");
language.onclick = () => { location.hash = tr("en", "zh"); };
window.addEventListener("hashchange", () => location.reload());
const icons: Record<string, string> = {
  "trash-2": "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  flag: "M5 21V4c6-5 9 5 15 0v10c-6 5-9-5-15 0",
  "chevron-up": "M6 15l6-6 6 6",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-right": "M9 6l6 6-6 6",
  "chevron-left": "M15 6l-6 6 6 6",
  plus: "M12 5v14M5 12h14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  pencil: "M4 16L17 3l4 4-13 13-5 1zM14 6l4 4",
  x: "M6 6l12 12M18 6L6 18",
  "corner-up-left": "M9 3L4 8l5 5M4 8h11a5 5 0 0 1 5 5v7",
  "corner-down-right": "M15 11l5 5-5 5m5-5H9a5 5 0 0 1-5-5V4",
  "file-text": "M6 2h8l5 5v15H5V2zM14 2v6h5M9 12h6m-6 4h6",
  repeat: "M16 2l4 4-4 4M20 6H7a4 4 0 0 0-4 4v2M8 22l-4-4 4-4M4 18h13a4 4 0 0 0 4-4v-2",
  link: "M11 6l2-2a5 5 0 0 1 7 7l-4 4a5 5 0 0 1-7 0M13 18l-2 2a5 5 0 0 1-7-7l4-4a5 5 0 0 1 7 0",
  "calendar-days": "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1",
  settings: "M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z",
  contrast: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 3v18M15 5v14m3-12v10",
  palette: "M12 3a9 9 0 0 0 0 18h.5a2 2 0 0 0 1.6-3.2 2 2 0 0 1 1.6-3.2H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3ZM7 12h.4M9 8.5h.4M13 7h.4M16.5 9h.4",
};
function icon(parent: HTMLElement, name: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  path.setAttribute("d", icons[name] || "");
  svg.append(path);
  parent.append(svg);
}

const theme = $(".theme");
icon(theme, "contrast");
document.body.classList.toggle("dark", window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
theme.onclick = () => document.body.classList.toggle("dark");
const guide = () => {
  const dialog = $<HTMLDialogElement>("#guide");
  dialog.showModal();
  dialog.scrollTop = 0;
};
function syncGuide() {
  guide();
  $("#guide-sync").focus();
}
$(".help").onclick = guide;
document.querySelectorAll<HTMLButtonElement>("[data-close]").forEach(button => {
  button.onclick = () => button.closest("dialog")!.close();
});

const appearance: ThemeOptions = { theme: "default", backgroundOpacity: 30 };
const displayLevels = $<HTMLSelectElement>("#display-levels");
const appearanceDialog = $<HTMLDialogElement>("#appearance");
const showAppearance = () => appearanceDialog.showModal();
icon($(".appearance"), "palette");
icon($("#appearance .dismiss"), "x");
$(".appearance").onclick = showAppearance;
let continuous = false;
displayLevels.onchange = () => render();

// Refresh just the calendar's colours while dragging the slider. Keep scroll
// position, open tasks and the currently focused control intact.
function paint() {
  applyTheme($("#calendar .dida-cal"), appearance);
  for (const button of document.querySelectorAll<HTMLElement>(".palette button")) {
    button.setAttribute("aria-pressed", String(button.dataset.theme === appearance.theme));
  }
}
for (const [id, name] of Object.entries(themeNames)) {
  const button = document.createElement("button");
  button.type = "button";
  button.title = name;
  button.dataset.theme = id;
  button.setAttribute("aria-pressed", String(id === appearance.theme));
  button.textContent = id === "default" ? tr("默认", "Default") : name;
  button.onclick = () => { appearance.theme = id; paint(); };
  $("#appearance .palette").append(button);
}

const imageFile = $<HTMLInputElement>("#wallpaper-file");
const thumbnail = $<HTMLImageElement>("#wallpaper-thumbnail");
const opacity = $<HTMLInputElement>("#wallpaper-opacity");
const imageAlert = $("#appearance [role=alert]");
function changeOpacity() {
  appearance.backgroundOpacity = opacity.valueAsNumber;
  $("#appearance output").textContent = opacity.value + "%";
  paint();
}
opacity.oninput = changeOpacity;
let imageRequest = 0;
function changeBackground(url?: string, name?: string) {
  if (appearance.backgroundUrl) URL.revokeObjectURL(appearance.backgroundUrl);
  appearance.backgroundUrl = url;
  if (url) thumbnail.src = url;
  else thumbnail.removeAttribute("src");
  thumbnail.hidden = $("#clear-image").hidden = !url;
  $("#wallpaper-name").textContent = name || tr("支持图片和 SVG 矢量图", "Images and SVGs supported");
  $("#choose-image").textContent = url ? tr("更换", "Change") : tr("选择图片", "Choose image");
  imageAlert.textContent = "";
  paint();
}
$("#choose-image").onclick = () => imageFile.click();
$("#clear-image").onclick = () => { imageRequest++; changeBackground(); };
imageFile.onchange = async () => {
  const file = imageFile.files?.[0];
  if (!file) return;
  imageFile.value = "";
  const request = ++imageRequest;
  if (!isBackgroundFile(file.name)) {
    imageAlert.textContent = tr("请选择 PNG、JPG、WebP、GIF、AVIF 或 SVG 文件。", "Choose a PNG, JPG, WebP, GIF, AVIF or SVG file.");
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (request === imageRequest) changeBackground(url, file.name);
  } catch {
    if (request === imageRequest) imageAlert.textContent = tr("无法显示这张图片，请换一张重试。", "This image can’t be displayed. Try a different file.");
  } finally {
    if (appearance.backgroundUrl !== url) URL.revokeObjectURL(url);
  }
};
$("#reset-appearance").onclick = () => {
  imageRequest++;
  appearance.theme = "default";
  changeBackground();
  opacity.value = "30";
  changeOpacity();
  displayLevels.value = "2";
  render();
};

const projects = [
  { id: "local:inbox", name: tr("收集箱", "Inbox"), color: "#598cec" },
  { id: "local:studio", name: tr("工作室", "Studio"), color: "#5876e9" },
  { id: "local:life", name: tr("生活", "Personal"), color: "#119e84" },
  { id: "local:reading", name: tr("阅读与写作", "Books & writing"), color: "#a667d7" },
  { id: "local:trip", name: tr("周末旅行", "Weekend trip"), color: "#df912e" },
];
let defaultId = projects[0].id;
const today = localDay(new Date());
const days = monthDays(today, false);
let seq = 0;
function task(projectId: string, startDate: string, title = ""): Task {
  return {
    id: "local-demo-" + (++seq), projectId, title, content: "", startDate, dueDate: "",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, isAllDay: !startDate.includes("T"),
    tags: [], priority: 0, repeatFlag: "", status: 0,
  };
}
const portfolio = { ...task("local:studio", days[12], tr("整理作品集", "Update portfolio")), dueDate: days[14], priority: 3 };
const photos = { ...task("local:studio", "", tr("筛选项目照片", "Select photos")), parentId: portfolio.id };
const tasks: Task[] = [
  task("local:studio", days[0], tr("月度计划", "Plan the month")),
  task("local:reading", days[2], tr("整理读书卡片", "Sort book notes")),
  task("local:life", days[3] + "T19:30", tr("羽毛球", "Badminton")),
  task("local:studio", days[5], tr("整理调研资料", "Review research")),
  task("local:trip", days[6], tr("选徒步路线", "Pick a hiking trail")),
  task("local:studio", days[7] + "T10:00", tr("需求评审", "Spec review")),
  task("local:reading", days[9], tr("读《看不见的城市》", "Read Invisible Cities")),
  task("local:life", days[10], tr("给绿植换盆", "Repot plants")),
  portfolio, photos,
  { ...task("local:studio", "", tr("挑选封面", "Choose cover")), parentId: photos.id },
  { ...task("local:studio", days[11], tr("汇总案例", "Collect case studies")), parentId: portfolio.id, status: 2 },
  task("local:trip", days[14], tr("预订民宿", "Book a cabin")),
  task("local:life", days[16] + "T18:00", tr("家庭聚餐", "Family dinner")),
  task("local:studio", days[17], tr("确认海报打样", "Review poster proof")),
  task("local:reading", days[18] + "T20:00", tr("读书会", "Book club")),
  { ...task("local:trip", days[20], tr("收拾行李", "Pack bags")), items: [
    { id: "bag-1", title: tr("防晒霜", "Sunscreen"), status: 1 },
    { id: "bag-2", title: tr("移动电源", "Power bank"), status: 0 },
    { id: "bag-3", title: tr("手电筒", "Flashlight"), status: 0 },
  ] },
  { ...task("local:trip", days[21], tr("海边露营", "Beach camping")), dueDate: days[23] },
  task("local:studio", days[24], tr("发布新主页", "Launch homepage")),
  task("local:life", days[25], tr("维修自行车", "Fix bike")),
  task("local:reading", days[26], tr("写旅行随笔", "Draft travel essay")),
  task("local:studio", days.at(-1)!, tr("月末复盘", "Monthly review")),
  { ...task("local:studio", today + "T10:30", tr("设计周会", "Design review")), tags: [tr("会议", "Meeting")], priority: 5,
    content: tr("确认下周的交付范围，提前准备设计稿。", "Prepare mockups and confirm next week’s deliverables."), repeatFlag: "RRULE:FREQ=WEEKLY" },
  { ...task("local:life", today, tr("领取快递", "Pick up parcel")), tags: [tr("日常", "Errands")] },
  task("local:reading", addDays(today, 1) + "T19:00", tr("写周报", "Weekly report")),
  { ...task("local:studio", addDays(today, -1), tr("发送会议纪要", "Send meeting notes")), priority: 5 },
  { ...task("local:trip", addDays(today, -1), tr("查天气预报", "Check forecast")), status: 2 },
  task("local:reading", "", tr("整理灵感片段", "Gather ideas")),
  task("local:life", "", tr("冲洗胶卷", "Develop film")),
];
const notes = new Map<string, { path: string; source: string }>();
const roots = new Set<string>();
const find = (id: string) => tasks.find(entry => entry.id === id)!;
function render() {
  calendar.render({ tasks, projects, appearance, levels: Number(displayLevels.value), continuous,
    connected: false, pending: 0, issues: 0, error: "", lastSync: "", syncing: false });
}
function commit(next: Task, markdown?: string) {
  const file = notes.get(next.id);
  const index = tasks.findIndex(entry => entry.id === next.id);
  if (file) file.source = updateNote(markdown ?? file.source, tasks[index], next);
  if (index === -1) tasks.push(next);
  else tasks[index] = next;
  refreshLinks();
  render();
}

function showForm(id: string, save: () => void) {
  const dialog = $<HTMLDialogElement>(id);
  const alert = dialog.querySelector<HTMLElement>('[role="alert"]')!;
  alert.textContent = "";
  dialog.querySelector("form")!.onsubmit = event => {
    event.preventDefault();
    try {
      save();
      dialog.close();
    } catch (error) {
      alert.textContent = error instanceof Error ? error.message : tr("保存失败", "Could not save changes.");
    }
  };
  dialog.showModal();
}

function refreshLinks() {
  const wanted = new Set(roots);
  for (const task of tasks) {
    if (!task.parentId) continue;
    if (roots.has(task.id)) wanted.add(task.parentId);
    if (roots.has(task.parentId)) wanted.add(task.id);
  }
  const paths = new Set([...notes.values()].map(file => file.path));
  for (const id of wanted) {
    if (notes.has(id)) continue;
    const t = find(id);
    const stem = "KotaraCal/" + t.title.replace(/[\\/:*?"<>|#^\[\]]/g, " ").trim();
    let path = stem + ".md";
    for (let n = 2; paths.has(path); n++) path = stem + " (" + n + ").md";
    notes.set(id, { path, source: newNote(t, "body") });
    paths.add(path);
  }
  const links = buildLinks(tasks, new Map(Array.from(notes, ([id, file]) => [id, file.path])));
  for (const [id, file] of notes) file.source = updateLinks(file.source, id, links.get(id)!);
}

function openNote(id: string) {
  const t = find(id);
  const created = !notes.has(id);
  roots.add(id);
  refreshLinks();
  const related = $("#related-notes");
  related.replaceChildren();
  for (const other of tasks) {
    if (other.parentId !== id && other.id !== t.parentId) continue;
    const button = document.createElement("button");
    button.textContent = (other.parentId === id ? tr("子任务 · ", "Subtask · ") : tr("父任务 · ", "Parent · ")) + other.title;
    button.type = "button";
    button.onclick = () => {
      const text = $<HTMLTextAreaElement>("#note textarea").value;
      try { if (text !== notes.get(id)!.source) commit(readNote(text, t), text); }
      catch (error) { $("#note [role=alert]").textContent = String(error); return; }
      $<HTMLDialogElement>("#note").close();
      openNote(other.id);
    };
    related.append(button);
  }
  const file = notes.get(id)!;
  $("#note-title").textContent = created ? tr("已创建示例笔记", "Sample note created") : tr("任务笔记", "Task note");
  $(".filename").textContent = file.path;
  const text = $<HTMLTextAreaElement>("#note textarea");
  text.value = file.source;
  showForm("#note", () => commit(readNote(text.value, t), text.value));
}

function edit(t: Task, creating = false) {
  const field = (name: string) => $<HTMLInputElement>("#editor [name=" + name + "]");
  const title = field("title"), all = field("all"), start = field("start"), end = field("end");
  $("#editor-title").textContent = t.parentId ? (creating ? tr("添加子任务 · ", "Add subtask · ") : tr("父任务 · ", "Parent · ")) + find(t.parentId).title
    : creating ? tr("新建任务", "New task") : tr("编辑任务", "Edit task");
  title.value = t.title;
  field("project").value = t.projectId;
  field("project").disabled = !!t.parentId || tasks.some(item => item.parentId === t.id);
  $("#add-list").hidden = field("project").disabled;
  field("priority").value = String(t.priority);
  field("content").value = t.content;
  field("tags").value = t.tags.join(tr("，", ", "));
  all.checked = t.isAllDay;
  const setType = () => { start.type = end.type = all.checked ? "date" : "datetime-local"; };
  setType();
  start.value = t.startDate;
  end.value = all.checked && t.dueDate ? taskSpan(t).last : t.dueDate;
  all.onchange = () => {
    const a = start.value.slice(0, 10), b = end.value.slice(0, 10);
    setType();
    start.value = a && a + (all.checked ? "" : "T09:00");
    end.value = b && b + (all.checked ? "" : "T10:00");
  };
  showForm("#editor", () => {
    if (!title.value.trim()) throw new Error(tr("请填写任务标题。", "Enter a task title."));
    if (start.value && end.value && end.value < start.value) throw new Error(tr("结束日期不能早于开始日期。", "The end date can’t be earlier than the start date."));
    commit({
      ...t, title: title.value.trim(), content: field("content").value, startDate: start.value,
      dueDate: all.checked && start.value && end.value ? addDays(end.value, 1) : end.value,
      isAllDay: all.checked, projectId: field("project").value, priority: Number(field("priority").value),
      tags: field("tags").value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean),
    });
  });
}

const projectSelect = $<HTMLSelectElement>("#editor [name=project]");
for (const project of projects) projectSelect.add(new Option(project.name, project.id));
function manageProject(id?: string, use = false) {
  const dialog = $<HTMLDialogElement>("#project");
  const current = projects.find(project => project.id === id);
  $("#project-title").textContent = current ? tr("编辑清单", "Edit list") : tr("新建清单", "New list");
  const slot = $("#project-form");
  slot.replaceChildren();
  projectForm(slot, current, defaultId, async draft => {
    if (projects.some(p => p !== current && p.name.toLowerCase() === draft.name.toLowerCase())) {
      throw new Error(tr("已有同名清单，请换个名称。", "A list with this name already exists. Choose another name."));
    }
    const project = current || { id: "local:project-" + ++seq, color: draft.color, name: draft.name };
    if (!current) projects.push(project);
    project.name = draft.name;
    if (draft.color) project.color = draft.color;
    if (draft.makeDefault) defaultId = project.id;
    projectSelect.replaceChildren(...projects.map(p => new Option(p.name, p.id)));
    if (use) projectSelect.value = project.id;
    render();
  }, () => dialog.close(), true);
  dialog.showModal();
}
$("#add-list").onclick = () => manageProject(undefined, true);
function removePreview(id: string) {
  const dialog = $<HTMLDialogElement>("#remove");
  const group = subtree(id, tasks);
  const children = group.slice(1);
  $("#remove-summary").textContent = tr(`「${group[0].title}」仅从本次预览中移除。刷新后恢复。`,
    `“${group[0].title}” will be removed from this demo until you reload.`);
  $("#remove ul").replaceChildren(...children.map(task => {
    const item = document.createElement("li");
    item.textContent = task.title;
    return item;
  }));
  const include = $<HTMLInputElement>("#remove input");
  const confirm = $<HTMLButtonElement>("#remove-confirm");
  $("#remove label").hidden = !children.length;
  include.checked = false;
  confirm.disabled = !!children.length;
  include.onchange = () => { confirm.disabled = !include.checked; };
  confirm.onclick = () => {
    if (children.length && !include.checked) return;
    for (const task of group) {
      tasks.splice(tasks.indexOf(task), 1);
      roots.delete(task.id);
      notes.delete(task.id);
    }
    dialog.close();
    refreshLinks();
    render();
  };
  dialog.showModal();
}

const calendar = new CalendarView($("#calendar"), {
  remove: removePreview,
  quickEdit: (_before, next, family) => {
    if (family) {
      for (const member of family) commit({ ...member, projectId: next.projectId });
    } else commit(next);
  },
  open: openNote,
  createProject: () => manageProject(),
  editProject: id => manageProject(id),
  edit: id => edit(find(id)),
  create: (day, project) => edit(task(project || defaultId, day), true),
  createChild: parentId => {
    const parent = find(parentId);
    edit({ ...task(parent.projectId, taskSpan(parent).first), parentId }, true);
  },
  toggleItem: (id, itemId) => {
    const current = find(id);
    commit({ ...current, items: current.items?.map(item => item.id === itemId
      ? { ...item, status: item.status ? 0 : 1 } : item) });
  },
  toggle: id => {
    const task = find(id);
    commit({ ...task, status: task.status ? 0 : 2 });
  },
  move: (id, day) => commit(reschedule(find(id), day)),
  setContinuous: value => { continuous = value; },
  sync: syncGuide, settings: syncGuide, issues: syncGuide,
}, icon);
render();
