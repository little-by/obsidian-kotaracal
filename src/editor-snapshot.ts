import type { App, MarkdownView, TFile } from "obsidian";
import { t } from "./i18n";

const normalize = (text: string) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

// Vault.process serializes disk changes, but an editor in another split or
// window may still be waiting for autosave. Check every live source view.
export function assertEditorSaved(app: App, file: TFile, source: string) {
  for (const leaf of app.workspace?.getLeavesOfType("markdown") ?? []) {
    const view = leaf.view as MarkdownView;
    if (view?.file !== file || view.getMode?.() !== "source" || !view.editor) continue;
    const current = view.editor.getValue();
    if (current !== source && normalize(current) !== normalize(source)) {
      throw new Error(t("编辑器中的内容已变化，请先保存笔记再重试。",
        "This note has unsaved changes in an editor. Save it and try again."));
    }
  }
}
