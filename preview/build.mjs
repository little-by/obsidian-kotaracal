import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL(".", import.meta.url));
const license = await readFile(new URL("../node_modules/yaml/LICENSE", import.meta.url), "utf8");
const project = await readFile(new URL("../LICENSE", import.meta.url), "utf8");
const { outputFiles } = await build({
  banner: { js: "/*! KotaraCal\n" + project + "\n*/\n/*! yaml\n" + license + "\n*/" },
  absWorkingDir: directory,
  entryPoints: ["preview.ts", "preview.css"],
  define: { __KOTARACAL_DIDA__: "false" },
  outdir: "out",
  write: false,
  bundle: true,
  minify: true,
  legalComments: "inline",
  target: "es2020",
});
const output = ext => outputFiles.find(file => file.path.endsWith(ext)).text;
const logo = await readFile(new URL("../logo.svg", import.meta.url), "utf8");
const page = await readFile(new URL("./preview.html", import.meta.url), "utf8");
await writeFile(new URL("../preview.html", import.meta.url), page
  .replace("<!-- brand-icon -->", () => logo.trim())
  .replace("/* CSS */", () => output(".css"))
  .replace("/* JS */", () => output(".js").replaceAll(/<\/script/gi, "<\\/script")));
