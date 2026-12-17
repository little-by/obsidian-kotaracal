import { t } from "./i18n";
import { hasControlChars } from "./text-safety";

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export type DavKind = "caldav" | "webdav";
export type DavRequest = (request: {
  url: string;
  method: string;
  headers: Record<string, string>;
  throw: false;
  body?: string;
}) => Promise<{ status: number; text: string; headers: Record<string, string> }>;

const query = '<?xml version="1.0" encoding="utf-8"?>' +
  '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
  '<d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR">' +
  '<c:comp-filter name="VTODO"/></c:comp-filter></c:filter></c:calendar-query>';
const properties = '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/></d:prop></d:propfind>';
const webFile = /^kotaracal-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/;
const maxRows = 10_000;
const taskLimit = 4 * 1024 * 1024;
const encoder = new TextEncoder();

function invalidUrl(): never {
  throw new Error(t("请使用 HTTPS 集合直链，不含账号、密码、查询参数或片段。",
    "Use a direct HTTPS collection URL without credentials, query parameters or a fragment."));
}

// Validate the raw segments *before* URL removes dot segments or normalizes
// backslashes. A server-supplied href never chooses a new credential target.
function address(input: string, base?: URL) {
  if (!input || input.length > 8192 || hasControlChars(input) || /[?#\\]/.test(input) ||
    /^\/\//.test(input) || /^[a-z][\w+.-]*:/i.test(input) && !/^https?:\/\/[^/]/i.test(input)) invalidUrl();
  const authority = /^https?:\/\/([^/]+)/i.exec(input)?.[1];
  if (authority?.includes("@") || (!base && !authority)) invalidUrl();
  try {
    const path = input.replace(/^https?:\/\/[^/]+/i, "");
    if (path.includes("//")) invalidUrl();
    for (const part of path.split("/")) {
      const name = decodeURIComponent(part);
      if (name === "." || name === ".." || hasControlChars(name) || /[/\\]|%[\da-f]{2}/i.test(name)) invalidUrl();
    }
    const url = new URL(input, base);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) invalidUrl();
    if (url.username || url.password || (base && base.origin !== url.origin)) invalidUrl();
    return url;
  } catch {
    // URL errors can include a private address or embedded credentials.
    invalidUrl();
  }
}

export function collectionUrl(input: string): string {
  const url = address(input.trim());
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.href;
}

function member(base: URL, input: string, kind: DavKind, listing = false) {
  const url = address(input, base);
  const root = decodeURIComponent(base.pathname);
  const path = decodeURIComponent(url.pathname);
  if (listing && (path === root || path + "/" === root)) return null;
  if (!path.startsWith(root)) invalidUrl();
  const name = path.slice(root.length);
  if (listing && kind === "webdav" && /^[^/]+\/$/.test(name)) return null;
  if (!name || name.includes("/")) invalidUrl();
  if (kind === "webdav" && !webFile.test(name)) {
    if (listing) return null;
    invalidUrl();
  }
  // Keep the exact configured prefix, even if the server encoded it differently.
  const target = new URL(base);
  target.pathname += kind === "webdav" ? name : url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  return target.href;
}

function strong(value?: string): string {
  // Weak validators and wildcard preconditions cannot protect a specific version.
  if (!value || value.length > 1024 || !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(value)) {
    throw new Error(t("DAV 服务器未提供有效的强 ETag，已停止同步以免覆盖任务。",
      "The DAV server did not return a strong ETag. Sync stopped to prevent overwriting tasks."));
  }
  return value;
}

function checkSize(text: string, limit = taskLimit) {
  if (text.length > limit || encoder.encode(text).length > limit) {
    throw new Error(t("DAV 数据过大，请缩小同步范围。", "DAV data is too large. Use a smaller collection."));
  }
}

function incomplete(): never {
  throw new Error(t("DAV 列表无效或不完整，已暂停该清单。", "The DAV listing is invalid or incomplete. This list was skipped."));
}

const children = (element: Element, name: string) => Array.from(element.children)
  .filter(child => child.namespaceURI === "DAV:" && child.localName === name);

function field(element: Element, name: string) {
  const items = children(element, name);
  if (items.length !== 1 || items[0].childElementCount) incomplete();
  return items[0].textContent?.trim() || "";
}

function parseListing(text: string, base: URL, kind: DavKind) {
  checkSize(text, 16 * 1024 * 1024);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) incomplete();
  const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
  if (root.namespaceURI !== "DAV:" || root.localName !== "multistatus" || root.childElementCount > maxRows + 2 ||
    root.getElementsByTagNameNS("*", "parsererror").length ||
    root.getElementsByTagNameNS("DAV:", "error").length ||
    root.getElementsByTagNameNS("DAV:", "number-of-matches-within-limits").length) incomplete();
  const responses = children(root, "response");
  if (responses.length > maxRows || responses.length !== root.getElementsByTagNameNS("*", "response").length ||
    Array.from(root.children).some(el => el.namespaceURI !== "DAV:" ||
      !["response", "responsedescription", "sync-token"].includes(el.localName)) ||
    (kind === "webdav" && !responses.length)) incomplete();
  const result = [];
  const seen = new Set<string>();
  for (const response of responses) {
    // A partial REPORT can end with a separate 507 status for the collection.
    if (children(response, "status").length) incomplete();
    const href = member(base, field(response, "href"), kind, true);
    const props: Element[] = [];
    const parts = children(response, "propstat");
    if (!parts.length) incomplete();
    for (const part of parts) {
      const status = /^HTTP\/[\d.]+ (\d{3})(?: |$)/.exec(field(part, "status"))?.[1];
      // Folders and unrelated files can legitimately have no getetag.
      if (status === "404") continue;
      const values = children(part, "prop");
      if (status !== "200" || values.length !== 1) incomplete();
      props.push(values[0]);
    }
    if (!href) continue;
    if (props.some(prop => children(prop, "resourcetype").some(type => children(type, "collection").length))) continue;
    const key = decodeURIComponent(new URL(href).pathname);
    const tags = props.filter(prop => children(prop, "getetag").length);
    if (seen.has(key) || tags.length !== 1) incomplete();
    seen.add(key);
    // WsgiDAV omits quotes in PROPFIND but returns the same token quoted
    // on GET. Normalize simple opaque names only, never weak or wildcard tags.
    const tag = field(tags[0], "getetag");
    const quoted = kind === "webdav" && /^[A-Za-z0-9_.:-]+$/.test(tag) ? '"' + tag + '"' : tag;
    result.push({ href, etag: strong(quoted) });
  }
  return result;
}

function httpError(status: number) {
  const reason = status === 401 || status === 403
    ? t("请检查用户名、应用密码和访问权限。", "Check your username, app password and permissions.")
    : status === 409 || status === 412
      ? t("远端已变更，请重新同步后核对。", "The remote resource changed. Sync again to review.")
      : t("请检查集合地址和服务器支持的操作。", "Check the collection URL and server capabilities.");
  return new Error("DAV (HTTP " + status + ") " + reason);
}

export class DavClient {
  private readonly base: URL;
  private readonly authorization: string;

  constructor(private readonly kind: DavKind, url: string, username: string, password: string,
    private readonly request: DavRequest) {
    if (kind !== "caldav" && kind !== "webdav") throw new Error(t("DAV 类型无效。", "Invalid DAV type."));
    this.base = new URL(collectionUrl(url));
    if (!username.trim() || !password || username.includes(":") || hasControlChars(username + password)
      || username.length + password.length > 4096) {
      throw new Error(t("请检查 DAV 用户名和应用密码。", "Check your DAV username and app password."));
    }
    this.authorization = "Basic " + btoa(String.fromCharCode(...encoder.encode(username + ":" + password)));
  }

  private async send(url: string, method: string, allowed: number[], headers: Record<string, string>, body?: string) {
    let response;
    // Obsidian's main window owns both timer operations, even if a popout
    // closes while waiting. The standalone transport tests run without a DOM.
    const timers = typeof window === "undefined" ? { setTimeout, clearTimeout } : window;
    let timer: ReturnType<typeof timers.setTimeout> | undefined;
    try {
      // The host transport has no AbortSignal. Bound the time it can block
      // other lists, and never retry a write until the next checked inventory.
      response = await Promise.race([
        this.request({ url, method, throw: false, body,
          headers: { Authorization: this.authorization, "Cache-Control": "no-cache", ...headers } }),
        new Promise<never>((_, reject) => { timer = timers.setTimeout(reject, 45_000); }),
      ]);
    } catch {
      throw new Error(t("无法连接 DAV 服务器，请检查网络和地址。", "Could not reach the DAV server. Check the network and URL."));
    } finally {
      timers.clearTimeout(timer);
    }
    if (!allowed.includes(response.status)) throw httpError(response.status);
    return response;
  }

  async list() {
    const calendar = this.kind === "caldav";
    const response = await this.send(this.base.href, calendar ? "REPORT" : "PROPFIND", [207],
      { Depth: "1", "Content-Type": "application/xml; charset=utf-8" }, calendar ? query : properties);
    return parseListing(response.text, this.base, this.kind);
  }

  async get(href: string) {
    const response = await this.send(member(this.base, href, this.kind)!, "GET", [200, 404], {});
    if (response.status === 404) return null;
    checkSize(response.text);
    const tags = Object.keys(response.headers).filter(name => name.toLowerCase() === "etag");
    return { etag: strong(tags.length === 1 ? response.headers[tags[0]] : undefined), text: response.text };
  }

  async put(href: string, text: string, etag?: string) {
    checkSize(text);
    const headers: Record<string, string> = {
      "Content-Type": this.kind === "caldav" ? "text/calendar; charset=utf-8" : "application/json; charset=utf-8",
    };
    if (etag === undefined) headers["If-None-Match"] = "*";
    else headers["If-Match"] = strong(etag);
    await this.send(member(this.base, href, this.kind)!, "PUT", [200, 201, 204], headers, text);
  }

  async remove(href: string, etag: string) {
    await this.send(member(this.base, href, this.kind)!, "DELETE", [200, 204], { "If-Match": strong(etag) });
  }
}
