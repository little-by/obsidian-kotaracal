// Run from the project root. See listing/README.md for local tool setup.
import {build} from "esbuild";
import {createRequire} from "node:module";
import {readFile, mkdir, writeFile, stat} from "node:fs/promises";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {zipSync,unzipSync} from "fflate";
const {chromium}=createRequire(resolve(".test-output/shop/package.json"))("playwright-core");
const {version,description}=JSON.parse(await readFile("manifest.json","utf8"));
const logo=await readFile("logo.svg","utf8");
const out=resolve("listing/out");
const bundle=await build({
  entryPoints:["listing/scenes.mjs","listing/scene.css"],bundle:true,format:"esm",target:"es2022",
  write:false,outdir:"out",alias:{"obsidian":resolve("listing/host.mjs")},define:{__KOTARACAL_DIDA__:"true"},
});
const code=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text;
const assets=["01-month","02-details","03-notes","04-week","05-sync"];
const data={};
const pages=[];
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,args:["--disable-background-networking","--disable-component-update","--disable-sync","--disable-extensions"]});
try {
 for (const lang of ["en","zh"]) for (const mobile of [false,true]) {
  const group=lang+"/"+(mobile?"mobile":"desktop");
  const viewport=mobile?{width:504,height:896}:{width:1200,height:800};
  const scale=mobile?900/viewport.width:1;
  const ctx=await browser.newContext({viewport,deviceScaleFactor:scale,locale:lang==="en"?"en-US":"zh-CN",
   offline:true, timezoneId:"Asia/Shanghai",hasTouch:mobile});
  await ctx.route("**/*",route=>route.abort());
  await mkdir(resolve(out,group),{recursive:true});
  const items=[];
  for (const [index,name] of assets.entries()) {
    const file=group+"/"+name+".png";
    const page=await ctx.newPage();
    const errors=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.clock.setFixedTime(new Date("2027-03-17T12:00:00+08:00"));
    await page.setContent(`<!doctype html><html lang="${lang}"><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <style>${code(".css")}</style><body class="${index===3?"dark":""}" data-scene="${index}" data-lang="${lang}">
      <header class="banner"><div><h1></h1><div class="caption"></div></div>
      <div class="wordmark">${logo}<strong>KotaraCal</strong><span class="number"></span></div></header>
      <main></main><script type="module">${code(".js").replaceAll(/<\/script/gi,"<\\/script")}</script></body></html>`);
    await page.waitForSelector('body[data-ready]',{timeout:4000}).catch(()=>{throw Error(file+" "+errors.join(" | "))});
    await page.evaluate(()=>document.fonts.ready);
    const checks=await page.evaluate(()=>{
      const content=document.querySelector(".preferences");
      const panel=document.querySelector(".dc-detail:not([hidden]) .dc-detail-body");
      const fields=document.querySelectorAll('input[type="password"]');
      const clipped=[...document.querySelectorAll('header,main,.screen,.dc-header,.dc-filters,.dc-footer,.props,article,.setting-item')]
       .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className);
      if(content&&content.scrollHeight>content.clientHeight+1)clipped.push("settings height +"+(content.scrollHeight-content.clientHeight));
      if(panel&&panel.scrollHeight>panel.clientHeight+1)clipped.push("popover");
      return {title:document.querySelector('h1').textContent,clipped,unsafe:[...fields].some(el=>el.value)||document.querySelector("main").innerText.includes("@")};
    });
    assert(!checks.unsafe && !errors.length,file+" unexpected data or script error");
    assert.equal(checks.clipped.length,0,file+" clipped UI: "+checks.clipped.join(", "));
    const png=await page.screenshot({type:"png",animations:"disabled"});
    assert.equal(png.readUInt32BE(16),mobile?900:1200);
    assert.equal(png.readUInt32BE(20),mobile?1600:800);
    assert(png.length<5_000_000 && png.length>12000,file);
    data[file]=png;
    items.push(`<a href="${file}"><img alt="${checks.title}" src="${file}"><span>${checks.title}</span></a>`);
    await page.close();
  }
  await ctx.close();
  console.log("Checked",group,items.length);
  const title=(lang==="en"?"English":"简体中文")+(mobile?" · 900 × 1600":" · 1200 × 800");
  pages.push(`<section><h2>${title}</h2><div class="grid ${mobile?"mobile":""}">${items.join("")}</div></section>`);
 }
} finally { await browser.close(); }
const store=await readFile("listing/STORE.md","utf8");
assert(store.includes(description));
data["STORE.md"]=Buffer.from(store);
data["logo.png"]=await readFile("logo.png");
data["logo.svg"]=Buffer.from(logo);
data["index.html"]=Buffer.from(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: file:; style-src 'unsafe-inline'">
<title>KotaraCal ${version} · Gallery</title>
<style>
*{box-sizing:border-box}body{background:#f5f5fb;color:#201e38;margin:0 auto;padding:4vw;max-width:1620px;font:16px/1.5 "Segoe UI","Microsoft YaHei",sans-serif}
header,header a{display:flex;align-items:center;gap:14px}header a{margin-left:auto}header img{width:46px}
h1{font-size:27px;margin:0}small,p{color:#656282}h2{font-size:19px;margin:34px 0 16px}
a{color:#453c86;text-decoration:none}a:hover{color:#745ede}a:hover img{box-shadow:0 0 0 3px #6d54d4}
.grid{display:grid;gap:20px;grid-template-columns:repeat(3,1fr)}.mobile{grid-template-columns:repeat(5,1fr)}
.grid img{display:block;width:100%;border-radius:11px;margin:0 0 8px;box-shadow:0 1px 4px #100d370f}
.grid span{font-size:14px;font-weight:600}@media(max-width:900px){.grid{grid-template-columns:1fr}.mobile{grid-template-columns:repeat(2,1fr)}header{flex-wrap:wrap}header a{margin:0}}
</style><header><img src="logo.png" alt=""><h1>KotaraCal <small>${version}</small></h1>
<a href="STORE.md">商店文案 / Listing copy ↗</a></header>
<p>点击图片查看原尺寸。每组选择一种语言。使用虚构任务，取自插件界面和本地演示环境。移动版为窄屏模拟，独立安卓应用未入镜。</p>
<p>Choose one language per set. Open a screenshot at full size. Fictional tasks in the plugin’s local demo host. Mobile layouts are simulated.</p>
${pages.join("")}</html>`);
const sha=b=>createHash("sha256").update(b).digest("hex");
data["SHA256SUMS.txt"]=Buffer.from(Object.keys(data).sort().map(k=>sha(data[k])+"  "+k+"\n").join(""));
for(const [key,value] of Object.entries(data))await writeFile(resolve(out,key),value);
const zip=zipSync(data,{level:6,mtime:new Date(2000,0,1)});
const check=unzipSync(zip);
for(const [key,value] of Object.entries(data))assert(value.equals(check[key]));
const path=resolve("listing","KotaraCal-"+version+"-media.zip");
await writeFile(path,zip);
console.log("Verified",Object.keys(data).length,"assets",(await stat(path)).size,sha(zip));
