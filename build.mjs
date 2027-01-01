import { build, context } from "esbuild";
import { readFile } from "node:fs/promises";
const license = await readFile(new URL("./node_modules/yaml/LICENSE", import.meta.url), "utf8");
const project = await readFile(new URL("./LICENSE", import.meta.url), "utf8");
const options = {
  // Include the optional connector in the plugin. The offline demo has its own build.
  define: { __KOTARACAL_DIDA__: "true" },
  banner: { js: "/*! KotaraCal\n" + project + "\n*/\n/*! yaml\n" + license +
    "\n*/\n/*! Conference data · https://github.com/ccfddl/ccf-deadlines\n" +
    project.replace("Copyright (c) 2026 KotaraCal contributors", "Copyright (c) 2021 CCFDDL") + "\n*/" },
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
} else {
  await build(options);
}
