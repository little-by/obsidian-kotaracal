// Bundle verified local outputs for manual upload. Never contact a remote or
// enumerate a build directory for inclusion. Keep Android opt-in and separate.
import {createHash} from "node:crypto";
import {readFile, writeFile, lstat, realpath, mkdir, readdir} from "node:fs/promises";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {unzipSync} from "fflate";

const args=process.argv.slice(2);
assert(args.length===0 || (args.length===1 && args[0]==="--android"),"Usage: node listing/stage.mjs [--android]");
const root=await realpath(".");
const sha=buf=>createHash("sha256").update(buf).digest("hex");
async function load(path){
  assert.equal(await realpath(path),resolve(root,path));
  assert((await lstat(path)).isFile());
  return readFile(path);
}
const {id,version}=JSON.parse(await load("manifest.json"));
assert.equal(id,"kotaracal");
assert.match(version,/^\d+\.\d+\.\d+$/);
const prefix="release-ready/"+version;
async function folder(path){
  await mkdir(path,{recursive:true});
  assert.equal(await realpath(path),resolve(root,path));
}
async function prepare(source, names, kind, archive, heading){
  const lines=(await load(source+"/SHA256SUMS.txt")).toString().trim().split(/\r?\n/);
  assert.equal(lines.length,names.length);
  const data=new Map();
  for (const name of names) {
    const bytes=await load(source+"/"+name);
    assert(lines.includes(sha(bytes)+"  "+name),"Checksum mismatch: "+name);
    const dest=kind==="android-test" && name==="preview.html"?"KotaraCal-android-preview-"+heading+".html":name;
    data.set(dest,bytes);
  }
  // Reject packages left over from a different source revision.
  const files=unzipSync(data.get(archive));
  for(const [name,bytes] of Object.entries(files)){
    const path=kind==="plugin"?name.replace(/^obsidian-kotaracal\//,""):name;
    assert(!path.includes("..") && !path.includes("\\") && !path.startsWith("/") && !path.includes(":"));
    assert((await load(path)).equals(bytes),"Source changed since build: "+path);
  }
  if(kind==="plugin"){
    for(const f of ["main.js","manifest.json","styles.css","preview.html"])assert((await load(f)).equals(data.get(f)));
  }
  const sumName=kind==="plugin"?"SHA256SUMS.txt":"Android-"+heading+"-SHA256SUMS.txt";
  data.set(sumName,Buffer.from([...data].map(([name,bytes])=>sha(bytes)+"  "+name+"\n").join("")));
  const dir=prefix+"/"+kind;
  await folder(dir);
  for(const entry of await readdir(dir,{withFileTypes:true})){
    assert(data.has(entry.name) && entry.isFile() && (await lstat(dir+"/"+entry.name)).nlink===1,
      "Unexpected file in "+dir+". Review it before proceeding.");
  }
  for (const [name,bytes] of data) {
    const path=dir+"/"+name;
    await writeFile(path,bytes);
    assert((await load(path)).equals(bytes));
  }
  console.log(dir+" · "+data.size+" verified files");
}
await folder("release-ready");
await folder(prefix);
const src="kotaracal-source-"+version+".zip";
await prepare("dist",["main.js","manifest.json","styles.css","preview.html","kotaracal-"+version+".zip",src],
  "plugin",src,version);
if(args.includes("--android")){
  const android=(await load("android/app/src/main/AndroidManifest.xml")).toString().match(/versionName="(\d+\.\d+\.\d+)"/)[1];
  const code="KotaraCal-android-source-"+android+".zip";
  await prepare("android/build",["KotaraCal-"+android+"-debug.apk",code,"preview.html"],"android-test",code,android);
}
