// Optional source distribution after the APK build. Uses the parent project's fflate.
import { createHash } from "node:crypto";
import { readFile, writeFile, realpath, lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, unzipSync } from "fflate";
import assert from "node:assert/strict";

const root=await realpath(fileURLToPath(new URL(".",import.meta.url)));
async function load(name){
  const path=resolve(root,name);
  assert.equal(await realpath(path),path);
  assert((await lstat(path)).isFile());
  return readFile(path);
}
const main="app/src/main/";
const pack="java/app/kotaracal/mobile/";
const assets=["index.html","mobile.css","mobile.js","tasks.js"];
const icons=["res/drawable/ic_alert.xml","res/drawable/ic_launcher.xml","res/drawable/ic_launcher_background.xml",
  "res/mipmap-anydpi-v26/ic_launcher.xml","res/mipmap-anydpi-v33/ic_launcher.xml"];
const sources=[
  "LICENSE","README.md","build.ps1","preview.png","preview.mjs","package.mjs",
  "tests/dav.ps1","tests/ui.test.mjs","tests/interop.mjs",
  main+"AndroidManifest.xml",...icons.map(name=>main+name),
  ...assets.map(name=>main+"assets/"+name),
  ...["MainActivity","Reminder","LocalStore","Credentials","WebDavClient","WebDavSync","WebDavDocument","WebDavHttps",
      "CalDavDocument","CalDavIds","DidaClient","DidaDocument","DidaSync"]
    .map(name=>main+pack+name+".java"),
  ...["Interop","WebDavLoopbackTest","WebDavTest","CalDavClientTest","CalDavDocumentTest","CalDavSyncTest",
      "DidaClientTest","DidaDocumentTest","DidaSyncTest"]
    .map(name=>"app/src/test/"+pack+name+".java"),
].sort();
const entries={};
const version=(await load(main+"AndroidManifest.xml")).toString().match(/versionName="(\d+\.\d+\.\d+)"/)[1];
for(const path of sources){
  const data=await load(path);
  assert(data.length>0);
  if(!path.endsWith(".png")){
    const text=data.toString();
    assert(!/(?:[a-z]:[\\/]+Users[\\/]+|\/Users\/[^/]+\/|\/home\/[^/]+\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[a-z0-9._~-]{24,}|(?:ghp_|github_pat_)[a-z0-9_]{20,})/i.test(text),"Check private data in "+path);
  }
  entries["android/"+path]=data;
}
const apkName="KotaraCal-"+version+"-debug.apk", sourceName="KotaraCal-android-source-"+version+".zip";
const apk=await load("build/"+apkName);
const unpacked=unzipSync(apk);
const expected=["AndroidManifest.xml","classes.dex","resources.arsc",...icons,"assets/LICENSE",...assets.map(n=>"assets/"+n)];
// Some apksigner versions also write the v1 manifest and signature files.
if ("META-INF/MANIFEST.MF" in unpacked) expected.push("META-INF/MANIFEST.MF","META-INF/KOTARACA.SF","META-INF/KOTARACA.RSA");
assert.deepEqual(Object.keys(unpacked).sort(),expected.sort());
for(const path of assets) assert(entries["android/"+main+"assets/"+path].equals(unpacked["assets/"+path]));
assert(entries["android/LICENSE"].equals(unpacked["assets/LICENSE"]));
assert(Buffer.from(unpacked["classes.dex"]).includes("https://api.dida365.com"),"Missing native Dida365 connector");
for(const [path,bytes] of Object.entries(unpacked)){
  const text=Buffer.from(bytes).toString();
  assert(!/api\.ticktick\.com/i.test(text),"Unexpected API in "+path);
  if(path.startsWith("assets/"))assert(!/api\.dida365\.com|\/open\/v1\b|Bearer\s/i.test(text),"Credentials must stay in native code");
}
assert(Buffer.from(unpacked["assets/mobile.js"]).includes("KotaraCal · "+version),"Mobile UI version mismatch");
const archive=zipSync(entries,{level:9,mtime:new Date(2000,0,1)});
const restored=unzipSync(archive);
for(const [path,data] of Object.entries(entries))assert(data.equals(restored[path]));
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const sums=[[apkName,apk],[sourceName,archive],["preview.html",await load("build/preview.html")]]
  .map(([path,data])=>hash(data)+"  "+path).join("\n");
for(const [name,data] of [[sourceName,archive],["SHA256SUMS.txt",sums+"\n"]]){
  const target=resolve(root,"build",name);
  const old=await lstat(target).catch(e=>{if(e.code!=="ENOENT")throw e;});
  assert(!old || (old.isFile() && old.nlink===1));
  await writeFile(target,data);
}
console.log("Verified "+sources.length+" mobile sources and "+expected.length+" APK entries\n"+sums);
