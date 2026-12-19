import type { Vault } from "obsidian";
import { t } from "./i18n";
import { hasControlChars } from "./text-safety";

export const themeNames: Record<string, string> = {
  get default() { return t("跟随 Obsidian", "Match Obsidian"); },
  get lagoon() { return t("青屿", "Lagoon"); },
  get iris() { return t("紫藤", "Wisteria"); },
  get sand() { return t("暖砂", "Warm sand"); },
  get midnight() { return t("午夜", "Midnight"); },
  get silver() { return t("银灰", "Silver"); },
};

export interface ThemeOptions {
  theme?: string;
  /** Only the local URI resolved for the current device, never persisted. */
  backgroundUrl?: string;
  backgroundOpacity?: number;
}

const normalize = (path: string) => path.trim().replace(/\\/g, "/").normalize("NFC");

export function isBackgroundFile(path: string): boolean {
  const value = normalize(path);
  return /\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(value) &&
    !hasControlChars(value) && !/[:?]/.test(value) && value.split("/").every(part => !!part && !part.startsWith("."));
}

// CSS image loading keeps vector files in the browser's static image context.
// Never insert file contents into the DOM or treat the user's path as CSS.
function imageUri(value: string): string {
  if (!value || hasControlChars(value) || /["\\]/.test(value)) return "";
  try {
    const url = new URL(value);
    if (url.username || url.password) return "";
    if (url.protocol === "app:" || url.protocol === "blob:") return url.href;
    // Mobile WebViews can serve attachments from a virtual local origin.
    if (url.host === "localhost" && (url.protocol === "capacitor:" ||
        (["https:", "http:"].includes(url.protocol) && url.pathname.startsWith("/_capacitor_file_/")))) {
      return url.href;
    }
  } catch { /* A missing or invalid image should leave the theme usable. */ }
  return "";
}

export function resolveBackground(vault: Pick<Vault, "getFileByPath" | "getResourcePath">, path: string): string {
  const value = normalize(path);
  if (!value) return "";
  if (!isBackgroundFile(value)) throw new Error(t("请选择库内的 PNG、JPG、WebP、GIF、AVIF 或 SVG 文件。",
    "Choose a PNG, JPG, WebP, GIF, AVIF or SVG file in this vault."));
  const file = vault.getFileByPath(value);
  if (!file || file.path !== value) throw new Error(t("找不到背景图片，请检查库内路径。",
    "Background image not found. Check its path in the vault."));
  const uri = imageUri(vault.getResourcePath(file));
  if (!uri) throw new Error(t("无法读取此背景图片，请重新选择库内文件。",
    "Cannot read this background image. Choose a different file in the vault."));
  return uri;
}

export function applyTheme(root: HTMLElement, options: ThemeOptions = {}) {
  const { theme, backgroundUrl, backgroundOpacity } = options;
  if (theme && theme !== "default" && Object.prototype.hasOwnProperty.call(themeNames, theme)) {
    root.dataset.dcTheme = theme;
  } else delete root.dataset.dcTheme;

  const uri = backgroundUrl && imageUri(backgroundUrl);
  const opacity = typeof backgroundOpacity === "number" && Number.isFinite(backgroundOpacity)
    ? Math.min(100, Math.max(0, Math.round(backgroundOpacity))) : 30;
  if (uri && opacity) {
    root.dataset.dcWallpaper = "true";
    root.style.setProperty("--dc-wallpaper", 'url("' + uri + '")');
    root.style.setProperty("--dc-visibility", opacity + "%");
  } else {
    delete root.dataset.dcWallpaper;
    root.style.removeProperty("--dc-wallpaper");
    root.style.removeProperty("--dc-visibility");
  }
}
