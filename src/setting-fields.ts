import { Notice, Setting } from "obsidian";
import type { Preferences, PreferencesValues } from "./dialogs";
import { t } from "./i18n";
import { message } from "./sync";
import { ApprovalCancelled } from "./upload-review";

type Key = keyof PreferencesValues | "token";
type Job = { run: () => void; timer?: number };
type Timing = "now" | "typing" | "blur";

// The plugin serializes configure() calls. Each edit sends only its own patch,
// so a draft or validation error in a different row cannot block this save.
export function settingFields(prefs: Preferences) {
  const rows = new Map<Key, HTMLElement>();
  const pending = new Map<Key, Job>();
  const revisions = new Map<Key, number>();
  let closed = false;

  function row(key: Key, name: string, parent: HTMLElement) {
    const setting = new Setting(parent).setName(name);
    setting.settingEl.dataset.kcField = key;
    rows.set(key, setting.settingEl);
    return setting;
  }

  function feedback(key: Key, text = "", warning = true) {
    const root = rows.get(key);
    if (!root || closed) return;
    let hint = root.querySelector<HTMLElement>(".kc-setting-feedback");
    if (!hint && !text) return;
    if (!hint) {
      hint = root.createDiv();
      hint.setAttribute("aria-live", "polite");
    }
    hint.className = "kc-setting-feedback " + (warning ? "dida-error" : "dida-help");
    hint.setText(text);
    const control = root.querySelector("input, select, [role=switch]");
    if (warning && text) control?.setAttribute("aria-invalid", "true");
    else control?.removeAttribute("aria-invalid");
  }

  function cancel(key: Key) {
    const job = pending.get(key);
    if (job?.timer !== undefined) window.clearTimeout(job.timer);
    pending.delete(key);
    revisions.set(key, (revisions.get(key) || 0) + 1);
    feedback(key);
  }

  function flush(key: Key) {
    const job = pending.get(key);
    if (!job) return;
    window.clearTimeout(job.timer);
    pending.delete(key);
    job.run();
  }

  function bindText(key: Key, input: HTMLInputElement) {
    input.addEventListener("blur", () => flush(key));
    input.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        input.blur();
        flush(key);
      }
    });
  }

  function failure(key: Key, error: unknown) {
    if (closed) {
      new Notice(t("设置未保存。", "Setting not saved. ") + message(error));
      return;
    }
    const target = error instanceof Error && "field" in error ? error.field as Key : key;
    feedback(rows.has(target) ? target : key, message(error), !(error instanceof ApprovalCancelled));
  }

  function save(key: keyof PreferencesValues, changes: Partial<PreferencesValues>, timing: Timing = "now",
    onError?: (error: unknown) => void, onSaved?: () => void) {
    if (closed) return;
    cancel(key);
    const revision = revisions.get(key);
    const job: Job = {
      run: () => {
        void prefs.configure(changes).then(() => {
          if (!closed && revisions.get(key) === revision) onSaved?.();
        }, error => {
          if (revisions.get(key) !== revision) return;
          if (!closed) onError?.(error);
          failure(key, error);
        });
      },
    };
    if (timing === "now") job.run();
    else {
      pending.set(key, job);
      if (timing === "typing") job.timer = window.setTimeout(() => flush(key), 400);
    }
  }
  function finish() {
    for (const key of pending.keys()) flush(key);
    closed = true;
  }
  return { row, save, cancel, feedback, failure, bindText, flush, finish };
}
