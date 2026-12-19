import { Platform, setIcon, type Plugin } from "obsidian";
import { t } from "./i18n";

/** Canvas has its own floating controls, separate from Obsidian's ribbon. */
export function registerMobileCanvasShortcut(plugin: Plugin, icon: string, open: () => void) {
  if (!Platform?.isMobile) return;
  const { workspace } = plugin.app;
  const mounted = new Map<HTMLElement, () => void>();
  function refresh() {
    const roots = new Set(workspace.getLeavesOfType("canvas")
      .filter(leaf => !leaf.isDeferred)
      .map(leaf => leaf.view.containerEl));
    for (const [root, dispose] of mounted) {
      if (!roots.has(root)) {
        dispose();
        mounted.delete(root);
      }
    }
    for (const root of roots) {
      if (!mounted.has(root)) mounted.set(root, watchControls(root, icon, open));
    }
  }
  plugin.registerEvent(workspace.on("active-leaf-change", refresh));
  plugin.registerEvent(workspace.on("layout-change", refresh));
  plugin.registerEvent(workspace.on("file-open", refresh));
  plugin.register(() => {
    for (const dispose of mounted.values()) dispose();
    mounted.clear();
  });
  refresh();
}

function watchControls(root: HTMLElement, icon: string, open: () => void) {
  const doc = root.ownerDocument;
  const win = doc.defaultView!;
  const events = new win.AbortController();
  const group = doc.createElement("div");
  group.className = "canvas-control-group kc-canvas-calendar";
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "canvas-control-item";
  button.setAttribute("aria-label", t("打开 KotaraCal 日历", "Open KotaraCal calendar"));
  setIcon(button, icon);
  group.append(button);
  // A tap must not start panning or selecting nodes on the board.
  for (const type of ["pointerdown", "touchstart", "mousedown"]) {
    button.addEventListener(type, event => event.stopPropagation(), { signal: events.signal });
  }
  button.addEventListener("click", event => {
    event.stopPropagation();
    open();
  }, { signal: events.signal });

  // There is no public Canvas toolbar API. Follow only this leaf's toolbar
  // and its ancestors once mounted, not every child of a large board.
  const observer = new win.MutationObserver(mount);
  function mount() {
    if (root.contains(group)) return;
    observer.disconnect();
    const controls = Array.from(root.querySelectorAll<HTMLElement>(".canvas-controls"))
      .find(el => !el.closest(".canvas-node, .internal-embed"));
    if (!controls) {
      observer.observe(root, { childList: true, subtree: true });
      return;
    }
    controls.append(group);
    for (let el: HTMLElement | null = controls; el; el = el.parentElement) {
      observer.observe(el, { childList: true });
      if (el === root) break;
    }
  }
  mount();
  return () => {
    observer.disconnect();
    events.abort();
    group.remove();
  };
}
