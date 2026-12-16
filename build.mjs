import { build, context, transform } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
const license = await readFile(new URL("./node_modules/yaml/LICENSE", import.meta.url), "utf8");
const project = await readFile(new URL("./LICENSE", import.meta.url), "utf8");
// Old integrations must never be revived by settings, imported data or a vault
// switch. The separately built private variant is the only opt-in.
const legacy = process.argv.includes("--with-legacy-provider");
const options = {
  define: { __KOTARACAL_DIDA__: String(legacy) },
  plugins: legacy ? [] : [{
    name: "omit-legacy-transport",
    setup(builder) {
      builder.onLoad({ filter: /[\\/]src[\\/]api\.ts$/ }, () => ({
        contents: 'export class DidaApi { constructor() { throw new Error("Provider unavailable"); } }',
        loader: "js",
      }));
    },
  }],
  banner: { js: "/*! KotaraCal\n" + project + "\n*/\n/*! yaml\n" + license + "\n*/" },
  entryPoints: { main: "src/main.ts", styles: "src/styles.css" },
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  platform: "browser",
  target: "es2020",
  outdir: ".",
  minify: true,
  logLevel: "info",
  legalComments: "inline",
};
if (process.argv.includes("--watch")) {
  const ctx = await context({ ...options, minify: false, sourcemap: "inline" });
  await ctx.watch();
} else if (legacy) {
  await build(options);
} else {
  // Fold the shared flag again after cross-module bundling so disabled
  // branches (including their old settings text) stay out of main.js.
  const { outputFiles } = await build({ ...options, write: false });
  for (const file of outputFiles) {
    const content = file.path.endsWith(".js")
      ? (await transform(file.text, { minify: true, treeShaking: true, target: options.target, legalComments: "inline" })).code
      : file.contents;
    await writeFile(file.path, content);
  }
}
