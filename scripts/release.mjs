import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { unzipSync, zipSync } from "fflate";

// Build from the public source tree only. Never zip the working directory,
// a local Obsidian installation, or the previous contents of dist/.
const root = await realpath(".");
async function regularFile(path) {
  const absolute = resolve(root, path);
  assert.equal(await realpath(absolute), absolute, "Unexpected redirected path: " + path);
  assert((await lstat(absolute)).isFile(), "Expected a regular file: " + path);
  const bytes = await readFile(absolute);
  assert(bytes.length > 0, "Empty file: " + path);
  return bytes;
}
const json = async path => JSON.parse((await regularFile(path)).toString());
const { id, version, name, author, description, minAppVersion, isDesktopOnly, fundingUrl } = await json("manifest.json");
const pkg = await json("package.json");
const lock = await json("package-lock.json");
assert.equal(id, "kotaracal");
assert.equal(name, "KotaraCal");
assert(author?.trim(), "Missing public author");
assert(description?.trim() && description.length <= 250 && description.endsWith("."), "Check community description");
assert.match(minAppVersion, /^\d+\.\d+\.\d+$/);
assert.equal(typeof isDesktopOnly, "boolean");
assert.equal(fundingUrl, "https://buymeacoffee.com/little_by");
assert.match(version, /^\d+\.\d+\.\d+$/);
for (const record of [pkg, lock, lock.packages[""]]) {
  assert.equal(record.name, id);
  assert.equal(record.version, version, "Inconsistent release version");
}
assert.equal((await json("versions.json"))[version], minAppVersion);
assert.equal(pkg.license, "MIT");

const plugin = ["main.js", "manifest.json", "styles.css"];
async function filesIn(folder, pattern) {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries.filter(e => e.isFile() && pattern.test(e.name)).map(e => folder + "/" + e.name);
}
const sources = [
  ".gitattributes", ".gitignore", ".github/workflows/check.yml",
  "PRIVACY.md", "PRIVACY.zh-CN.md", "DISCLAIMER.md", "THIRD_PARTY_NOTICES.md",
  "logo.svg", "logo-mono.svg", "logo.png", "branding/preview.png",
  "branding/buy-me-a-coffee.png", "branding/wechat-appreciation.jpg",
  "LICENSE", "README.md", "README.zh-CN.md", "CHANGELOG.md", "RELEASING.md",
  "package.json", "package-lock.json", "manifest.json", "versions.json", "tsconfig.json",
  "build.mjs", "scripts/release.mjs", "preview.png", "preview/english.png",
  "scripts/ccf-catalog.py", "scripts/ccf-dates.mjs", "scripts/ccf-dates.ts",
  "src/ccf-catalog.json", "src/ccf-dates.json", "src/ccf-official.json", "src/ccf-journals.json", "src/ccf-b-reviews.json",
  "preview/build.mjs", "preview/icons.ts", "preview/preview.ts", "preview/preview.css", "preview/preview.html",
  ...await filesIn("src", /^[a-z][a-z0-9-]*\.(?:ts|css)$/),
  ...await filesIn("tests", /^[a-z][a-z0-9-]*\.test\.ts$/),
].sort();

const files = new Map();
for (const path of new Set([...sources, ...plugin, "preview.html"])) {
  const bytes = await regularFile(path);
  if (!/\.(?:png|jpe?g)$/i.test(path)) {
    const text = bytes.toString();
    // Keep diagnostics free of any sensitive values they detect.
    const sensitive = /(?:[a-z]:[\\/]+Users[\\/]+|\/Users\/[^/]+\/|\/home\/[^/]+\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[a-z0-9._~-]{24,}|"secretId"\s*:\s*"(?:dida-calendar|kotaracal-token)-|(?:ghp_|github_pat_)[a-z0-9_]{20,})/i;
    // These public conference hosts use "home" as a CFP route segment.
    // Exclude only the known URL prefix, still scan every subsequent byte.
    const scan = text.replaceAll("https://www.ihmmsec.org/cms/home/index.html", "ihmmsec-index")
      .replaceAll("https://www.ihmmsec.org/cms/home/home2026.html", "ihmmsec-2026")
      .replace(/https?:\/\/(?:conf\.researchr\.org|(?:pldi|popl)\d{2}\.sigplan\.org|20\d{2}\.splashcon\.org)\/home\//gi, "public-cfp/");
    assert(!sensitive.test(scan), "Check for private data in " + path);
    if (path === "main.js" || path === "preview.html") {
      assert(!/api\.ticktick\.com/i.test(text), "Unexpected TickTick API in " + path);
      if (path === "main.js") {
        assert(text.includes("Copyright (c) 2021 CCFDDL"), "Missing CCFDDL notice");
        assert(/["'`]https:\/\/api\.dida365\.com\/open\/v1["'`]/.test(text), "Missing Dida365 Open API in plugin");
      } else {
        assert(!/dida365\.com|\/open\/v1\b/i.test(text), "Dida365 transport in offline preview");
      }
      assert(!text.includes("sourceMappingURL="), "Expected a production build");
      assert(text.includes("MIT License") && text.includes("Eemeli Aro"), "Missing license notice");
    }
    if (path.endsWith(".md")) {
      for (const [, src] of text.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi)) {
        assert(sources.includes(src), "Expected a local image in the source package: " + src);
      }
      for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (!target.startsWith("#") && !target.startsWith("https://")) {
          assert(sources.includes(target.split("#")[0]), "Missing document target: " + target);
        }
      }
    }
  }
  files.set(path, bytes);
}

for (const path of ["README.md", "README.zh-CN.md"]) {
  const readme = files.get(path).toString();
  for (const service of ["CalDAV", "WebDAV", "滴答清单", fundingUrl, "PRIVACY", "LICENSE"]) {
    assert(readme.includes(service), "Missing public disclosure in " + path + " (" + service + ")");
  }
}
const imports = [...files.get("main.js").toString().matchAll(/\brequire\(["']([^"']+)["']\)/g)];
if (!isDesktopOnly) assert.deepEqual([...new Set(imports.map(match => match[1]))], ["obsidian"],
  "Review external dependencies for mobile support");

function archive(folder, names) {
  const entries = Object.fromEntries(names.map(name => [folder + "/" + name, files.get(name)]));
  // Fixed DOS timestamp makes identical inputs produce identical ZIPs.
  const zip = zipSync(entries, { level: 9, mtime: new Date(2000, 0, 1) });
  const restored = unzipSync(zip);
  assert.deepEqual(Object.keys(restored).sort(), Object.keys(entries).sort());
  for (const [name, bytes] of Object.entries(entries)) {
    assert(bytes.equals(restored[name]), "ZIP verification failed: " + name);
  }
  return zip;
}

const assets = new Map([...plugin, "preview.html"].map(name => [name, files.get(name)]));
assets.set(id + "-" + version + ".zip", archive(id, plugin));
assets.set("kotaracal-source-" + version + ".zip", archive("obsidian-kotaracal", sources));
await mkdir("dist", { recursive: true });
assert.equal(await realpath("dist"), resolve(root, "dist"));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const sums = [...assets].map(([name, bytes]) => hash(bytes) + "  " + name).join("\n");
assets.set("SHA256SUMS.txt", Buffer.from(sums + "\n"));
for (const [name, bytes] of assets) {
  const path = "dist/" + name;
  const previous = await lstat(path).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  assert(!previous || (previous.isFile() && previous.nlink === 1), "Unsafe output path: " + path);
  await writeFile(path, bytes);
  assert.equal(hash(await regularFile(path)), hash(bytes));
  console.log("Verified " + path);
}
console.log("Plugin files: " + plugin.length + " | Source files: " + sources.length);
