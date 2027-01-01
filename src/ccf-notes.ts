import type { App } from "obsidian";
import { t } from "./i18n";
import { TaskNotes } from "./notes";
import { assertEditorSaved } from "./editor-snapshot";
import {
  classification, journalReview, kindName, localLabel, noDate, pastLabel, roundLabel, seriesNote, sourceTime, venueLinkLabel, webLink,
  type CcfRecord, type CcfSlot,
} from "./ccf";

// Public feed text is data, never Markdown embeds, HTML, comments or links.
const literal = (value: string) => value.replace(/[\r\n\t]/g, " ").replace(/[\\<>[\]*_!|#`~$&{}%]/g, "\\$&");
const link = (url: string, label: string) => webLink(url)
  ? "[" + label + "](<" + new URL(url).href.replace(/>/g, "%3E") + ">)" : "";
const end = "<!-- /kotaracal-ccf -->";

export function noteDetails(record: CcfRecord, year: number | undefined, source: string, asOf: string) {
  const { venue: v, slots, info } = record;
  const lines = [
    "## " + literal(v.name),
    "", "**" + literal(classification(v)) + "**",
    "", t("数据日期 ", "Data as of ") + asOf + " · " +
      [link(source, t("CCF 目录", "CCF directory")), link(v.url, venueLinkLabel(v)), info && link(info.link, t("期刊来源", "Journal source")),
        info?.submissionLink && link(info.submissionLink, t("投稿信息", "Submission information"))].filter(Boolean).join(" · "),
  ];
  const series = seriesNote(v.id);
  if (series) lines.push("", link(series[1], series[0]));
  if (v.kind === "journal" && !info?.closed) {
    lines.push("", t("常规投稿 · ", "Regular submissions · ") + (info?.rolling
      ? t("滚动投稿", "Rolling submissions") : t("请查投稿指南。日期仅适用于标明的批次或专题，部分限受邀稿或会议扩展稿。", "Check the guidelines. Dates apply to the named calls only. Some require an invitation or a conference extension.")),
    "", t("审稿周期 · ", "Review interval · ") + literal(journalReview(info)));
  }
  if (!year && !slots.length) lines.push("", noDate(record));
  for (const slot of slots.filter(s => s.row.year === year)) {
    const d = slot.row;
    lines.push("", "### " + literal(roundLabel(d)), "",
      "- **" + pastLabel(slot) + "** · " + literal(sourceTime(d)));
    if (slot.time) lines.push("- " + t("本机时间", "Device time") + " · " + localLabel(slot) + " " + Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (d.abstract) lines.push("- " + t("摘要或注册", "Abstract or registration") + " · " + literal(d.abstract + " " + d.zone));
    if (v.kind === "conference" || d.notification) lines.push("- " + t("审稿周期", "Review interval") + " · " + literal(slot.review));
    if (webLink(d.link)) lines.push("- " + link(d.link, t("核对征稿信息", "Verify the call")));
  }
  if (v.kind === "conference") lines.push("", t("数据来自 CCFDDL、会议官网和征稿存档。历史记录可能早于最近一届。时区和钟点可能采用数据源默认值，审稿周期按截稿日至通知日计算，实际以主办方为准。",
    "Dates come from CCFDDL, organizers and archived calls. Historical records may predate the last edition. Times and zones may be defaults. Review intervals run from deadline to decision. Verify the call."));
  lines.push("", t("此区域在从投稿日历重新打开时更新。请在「我的笔记」下记录个人内容。",
    "Reopening from the submission calendar updates this section. Write personal content under My notes."));
  return lines.join("\n");
}

// A fingerprint lets us update just our section when a date changes. Leave
// the entire document intact if the user has edited the generated text.
async function fingerprint(body: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}
export async function venueNote(app: App, folder: string, record: CcfRecord, slot: CcfSlot | undefined, source: string, asOf: string) {
  const { vault } = app;
  const v = record.venue;
  const key = v.id + "/" + (slot?.row.year ?? "guide");
  const name = (v.short.slice(0, 48) + " " + (slot?.row.year ?? kindName(v))).replace(/[^\p{L}\p{N} .+-]/gu, "-");
  const dir = await new TaskNotes(app).ensureFolder([folder, "CCF"].filter(Boolean).join("/"));
  const path = dir + name + " (" + v.id.replace(/[^a-zA-Z0-9-]/g, "-") + ").md";
  const body = noteDetails(record, slot?.row.year, source, asOf);
  const block = "<!-- kotaracal-ccf " + await fingerprint(body) + " -->\n" + body + "\n" + end;
  const marker = "ccf-venue: " + JSON.stringify(key);
  const file = vault.getFileByPath(path) ?? vault.getMarkdownFiles().find(f =>
    app.metadataCache.getFileCache(f)?.frontmatter?.["ccf-venue"] === key);
  if (!file) {
    const text = ["---", marker, "ccf-rank: " + v.rank, "tags: [CCF/" + v.rank + ", CCF/" + v.kind + "]", "---",
      "", "# " + literal(name), "", block, "", "## " + t("我的笔记", "My notes"), "", ""].join("\n");
    return { file: await vault.create(path, text), preserved: false };
  }
  const old = await vault.read(file);
  const match = /<!-- kotaracal-ccf ([0-9a-f]{64}) -->\r?\n([\s\S]*?)\r?\n<!-- \/kotaracal-ccf -->/.exec(old);
  if (!old.replace(/\r\n/g, "\n").startsWith("---\n" + marker + "\n") || !match ||
      await fingerprint(match[2].replace(/\r\n/g, "\n")) !== match[1]) return { file, preserved: true };
  if (match[2].replace(/\r\n/g, "\n") !== body) {
    assertEditorSaved(app, file, old);
    await vault.process(file, current => {
      if (current !== old) throw new Error(t("笔记刚刚发生变化，请重新打开。", "Note changed. Reopen it."));
      return old.replace(match[0], () => old.includes("\r\n") ? block.replace(/\n/g, "\r\n") : block);
    });
  }
  return { file, preserved: false };
}
