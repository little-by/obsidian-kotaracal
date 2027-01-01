import type { DavInput } from "./dav-dialog";
import { DavClient, collectionUrl, isJsonObject, type DavRequest } from "./dav-client";
import { t } from "./i18n";
import { withDav, type DavList } from "./routing";
import type { State } from "./sync";

type Secrets = {
  getSecret(key: string): string | null | undefined;
  setSecret(key: string, value: string): void;
};
function secretKey(id: string) {
  if (!/^dav:[0-9a-f-]{36}$/.test(id)) throw new Error(t("DAV 清单标识无效。", "Invalid DAV list ID."));
  return "kotaracal-dav-" + id.slice(4);
}
const reconnect = () => new Error(t("请使用原清单的地址和用户名重新连接。", "Reconnect with the original list URL and username."));

async function identity(kind: string, url: string, user: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([kind, url, user]));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), x => x.toString(16).padStart(2, "0")).join("");
}

// The target and credentials are one secret. Editing data.json must never
// redirect an existing password to another URL, even on the same server.
export class DavAccounts {
  constructor(private state: State, private secrets: Secrets, private request: DavRequest,
    private persist: () => Promise<void>) {}

  private requireActive(kind: DavList["kind"]) {
    if (this.state.syncMethod !== undefined && this.state.syncMethod !== kind) {
      throw new Error(t("该 DAV 服务未启用，请先在「连接与同步」中切换服务。",
        "This DAV service is inactive. Select it in Connections and sync first."));
    }
  }

  connected(list: DavList) {
    return !!this.secrets.getSecret(secretKey(list.id));
  }

  async open(list: DavList) {
    this.requireActive(list.kind);
    if (!list.enabled) throw new Error(t("请先恢复此清单同步。", "Resume sync for this list first."));
    const value = this.secrets.getSecret(secretKey(list.id));
    if (!value) throw reconnect();
    let account: unknown;
    try { account = JSON.parse(value); } catch { throw reconnect(); }
    if (!isJsonObject(account) || account.id !== list.id || account.kind !== list.kind || typeof account.url !== "string" ||
        typeof account.username !== "string" || typeof account.password !== "string" ||
        await identity(list.kind, account.url, account.username) !== list.identity ||
        new URL(account.url).host !== list.host) throw reconnect();
    return { url: account.url,
      client: new DavClient(list.kind, account.url, account.username, account.password, this.request) };
  }

  async test(input: DavInput) {
    this.requireActive(input.kind);
    if (input.reconnectId) {
      const previous = this.state.davLists?.find(l => l.id === input.reconnectId);
      if (!previous || previous.identity !== await identity(input.kind, collectionUrl(input.url), input.username.trim())) throw reconnect();
    }
    const client = new DavClient(input.kind, input.url, input.username.trim(), input.password, this.request);
    return (await client.list()).length;
  }

  async add(input: DavInput) {
    const { kind, password } = input;
    this.requireActive(kind);
    const url = collectionUrl(input.url), username = input.username.trim(), name = input.name.trim();
    if (!name || /[\r\n]/.test(name) || name.length > 100) throw new Error(t("请输入清单名称（最多 100 字）。", "Enter a list name up to 100 characters."));
    const key = await identity(kind, url, username);
    const previous = this.state.davLists?.find(l => l.identity === key);
    if (input.reconnectId && previous?.id !== input.reconnectId) throw reconnect();
    if (previous && this.connected(previous)) throw new Error(t("该清单已连接。要更换密码，请先断开。", "List already connected. Disconnect first to replace its password."));
    await this.test(input);
    const id = previous?.id ?? "dav:" + crypto.randomUUID();
    const list: DavList = { ...previous, id, kind, name, enabled: true, host: new URL(url).host, identity: key };
    delete list.error;
    const secret = secretKey(id);
    this.secrets.setSecret(secret, JSON.stringify({ id, kind, url, username, password }));
    try { await this.replace(list); }
    catch (error) { this.secrets.setSecret(secret, ""); throw error; }
    return list;
  }

  async setEnabled(id: string, enabled: boolean, forget = false) {
    const list = this.state.davLists?.find(l => l.id === id);
    if (list) this.requireActive(list.kind);
    if (!list || (enabled && !this.connected(list))) throw reconnect();
    const next = { ...list, enabled };
    delete next.error;
    await this.replace(next, forget);
    if (forget) this.secrets.setSecret(secretKey(id), "");
  }

  private async replace(list: DavList, forget = false) {
    const { davLists, projects, nativeEnabled, uploads } = this.state;
    this.state.davLists = [...(davLists ?? []).filter(l => l.id !== list.id), list];
    this.state.projects = withDav(projects, this.state.davLists);
    // Switching services and pausing a list keep consent. Explicitly
    // forgetting a connection requires a fresh review on reconnect.
    if (forget && this.state.nativeProject === list.id) {
      this.state.nativeEnabled = false;
      this.state.uploads = uploads && { body: uploads.body };
    }
    try { await this.persist(); }
    catch (error) {
      this.state.davLists = davLists;
      this.state.projects = projects;
      this.state.nativeEnabled = nativeEnabled;
      this.state.uploads = uploads;
      throw error;
    }
  }
}
