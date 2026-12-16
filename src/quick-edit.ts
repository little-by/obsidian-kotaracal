import type { Project, Task } from "./model";
import { moveFamily } from "./hierarchy";
import { quickDate } from "./quick-date";
import { t } from "./i18n";
import { dav } from "./routing";

export const priorities: Record<number, string> = {
  get 5() { return t("高优先级", "High priority"); },
  get 3() { return t("中优先级", "Medium priority"); },
  get 1() { return t("低优先级", "Low priority"); },
};
export const quickLabels = {
  get date() { return t("日期", "date"); },
  get project() { return t("清单", "list"); },
  get priority() { return t("优先级", "priority"); },
  get tags() { return t("标签", "tags"); },
  get title() { return t("标题", "title"); },
};
export type QuickField = keyof typeof quickLabels;
export type QuickEdit = (before: Task, next: Task, family?: Task[]) => Promise<void> | void;

export function quickPanel(
  panel: HTMLElement, field: QuickField, task: Task, tasks: Task[], projects: Project[], today: string,
  save: (next: Task, family?: Task[]) => void, cancel: () => void, layout: () => void,
  createProject?: () => void,
) {
  const doc = panel.ownerDocument;
  const body = doc.createElement("div");
  panel.append(body);
  const action = (parent: HTMLElement, text: string, run: () => void, label = text) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.setAttribute("aria-label", label);
    button.onclick = event => { event.stopPropagation(); run(); };
    parent.append(button);
    return button;
  };
  const input = (label: string, value = "") => {
    const el = doc.createElement("input");
    el.type = "text";
    el.value = value;
    el.placeholder = label;
    el.setAttribute("aria-label", label);
    body.append(el);
    return el;
  };
  const footer = (label: string, run: () => void) => {
    const bar = doc.createElement("div");
    bar.className = "dc-quick-buttons";
    body.append(bar);
    action(bar, t("取消", "Cancel"), cancel);
    action(bar, label, run).className = "dc-primary";
  };
  const options = () => {
    const list = doc.createElement("div");
    list.className = "dc-choices";
    body.append(list);
    return list;
  };
  if (field === "date") {
    quickDate(body, task, today, save, cancel);
    return;
  }
  if (field === "project") {
    let family: Task[];
    try { family = moveFamily(task, tasks); }
    catch (error) {
      body.textContent = (error as Error).message;
      action(body, t("关闭", "Close"), cancel);
      return;
    }
    const pick = (project: Project) => {
      if (project.id === task.projectId) return cancel();
      const next = { ...task, projectId: project.id };
      if (family.length === 1) return save(next);
      body.replaceChildren();
      const hint = doc.createElement("div");
      hint.className = "dc-move-hint";
      const closed = family.some(item => item.status);
      hint.textContent = t(
        `将「${family[0].title}」及已加载的子任务（共 ${family.length} 项${closed ? "，含已结束任务" : ""}）一起移至「${project.name}」，保留原层级。`,
        `Move “${family[0].title}” and its loaded subtasks to “${project.name}”? ` +
        `All ${family.length} tasks${closed ? ", including closed tasks," : ""} will keep their hierarchy.`,
      );
      body.append(hint);
      footer(t("确认移动", "Confirm move"), () => save(next, family));
      layout();
    };
    const search = projects.length > 6 ? input(t("搜索清单", "Search lists")) : undefined;
    const list = options();
    const draw = () => {
      list.replaceChildren();
      const text = search?.value.trim().toLowerCase() ?? "";
      for (const project of projects) {
        if (!project.name.toLowerCase().includes(text)) continue;
        const b = action(list, project.name, () => pick(project), t("移至 ", "Move to ") + project.name);
        b.setAttribute("aria-pressed", String(project.id === task.projectId));
        b.style.setProperty("--dc-color", /^#[a-f0-9]{6}$/i.test(project.color ?? "") ? project.color! : "var(--dc-accent)");
      }
      if (!list.childElementCount) list.textContent = t("未找到匹配的清单", "No matching lists");
    };
    draw();
    if (search) search.oninput = () => { draw(); layout(); };
    if (createProject) {
      action(body, t("＋ 新建清单", "+ New list"), createProject, t("新建任务清单", "Create a list")).className = "dc-new-list";
    } else if (projects.length === 1) {
      const info = doc.createElement("div");
      info.textContent = dav(task.projectId)
        ? t("此任务只与当前清单同步。可在设置中管理连接。", "This task syncs only with this list. Manage the connection in settings.")
        : t("可在日历顶部新建清单，或同步已有清单。", "Create a list at the top of the calendar or sync your existing lists.");
      body.append(info);
    }
    return;
  }
  if (field === "priority") {
    const list = options();
    for (const priority of [5, 3, 1, 0]) {
      const b = action(list, priorities[priority] || t("无优先级", "No priority"), () => save({ ...task, priority }));
      b.setAttribute("aria-pressed", String(priority === task.priority));
      b.dataset.priority = String(priority);
    }
    return;
  }
  const tags = field === "tags";
  const el = input(tags ? t("标签，用逗号分隔", "Tags, separated by commas") : t("任务标题", "Task title"), tags ? task.tags.join(t("，", ", ")) : task.title);
  const apply = () => {
    if (!tags && !el.value.trim()) {
      el.setCustomValidity(t("任务标题不能为空。", "Enter a task title."));
      el.reportValidity();
      return;
    }
    const values = el.value.split(/[,，]/).map(t => t.trim().replace(/^#/, "")).filter(Boolean);
    save(tags ? { ...task, tags: [...new Set(values)] } : { ...task, title: el.value.trim() });
  };
  el.oninput = () => el.setCustomValidity("");
  el.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      apply();
    }
  };
  footer(t("应用", "Apply"), apply);
  el.focus({ preventScroll: true });
  el.select();
}
