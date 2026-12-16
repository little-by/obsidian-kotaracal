// Browser-only demo. The APK uses the exact unbundled layout and scripts.
// No native connection, permission prompts or calendar files in this preview.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const file = p => new URL(p, import.meta.url);
const source = async name => (await readFile(file("app/src/main/assets/" + name), "utf8")).replace(/\r\n/g,"\n");
const css = await source("mobile.css");
const js = await source("tasks.js") + "\n" + await source("mobile.js");
const digest = value => "'sha256-" + createHash("sha256").update(value).digest("base64") + "'";
const license = await readFile(file("LICENSE"), "utf8");
let html = (await source("index.html"))
  .replace("style-src 'self'; script-src 'self'", "style-src " + digest(css) + "; script-src " + digest(js))
  .replace(/  <link rel="stylesheet".*\n(  <script.*\n){2}/, () => "  <style>" + css + "</style>\n")
  .replace("</body>", () => "<script>"+js+"</script>\n</body>");
if (/\b(?:src|href)=|https?:\/\/|<\/script/i.test(js) || /<link rel=/.test(html)) throw Error("Verify demo assets");
await mkdir(file("build/"), {recursive:true});
await writeFile(file("build/preview.html"), html+"\n<!--\n"+license+"\n-->\n");
