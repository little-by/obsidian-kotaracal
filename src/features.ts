// Build-time only. The release and preview builds explicitly define the flag.
// Unbundled tests also exercise the retained integration.
declare const __KOTARACAL_DIDA__: boolean;
export const DIDA_ENABLED = typeof __KOTARACAL_DIDA__ === "undefined" ? true : __KOTARACAL_DIDA__;
export const LOCAL_INBOX = "local:inbox";
export const localList = (id: string) => id.startsWith("local:");
