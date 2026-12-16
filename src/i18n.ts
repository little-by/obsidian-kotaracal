export type Language = "zh" | "en";
export type LanguagePreference = "auto" | Language;

// The plugin and offline demo load in separate JS contexts. Keep the
// translation layer independent of Obsidian so both can use the same UI.
let active: Language = "zh";

export function setLanguage(preference: LanguagePreference = "auto", host = "en"): void {
  if (preference === "zh" || preference === "en") active = preference;
  else active = /^zh(?:[-_]|$)/i.test(host) ? "zh" : "en";
}

export function isEnglish(): boolean { return active === "en"; }
export function locale() { return isEnglish() ? "en-US" as const : "zh-CN" as const; }
export function t(zh: string, en: string): string { return isEnglish() ? en : zh; }
