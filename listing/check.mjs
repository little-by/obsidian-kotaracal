// Maintainer tooling only. Run from the project root with the isolated
// dev tools installed as described in listing/README.md.
import {createRequire} from "node:module";
import {resolve,relative} from "node:path";
const tools=createRequire(resolve(".test-output/shop/package.json"));
const { ESLint }=tools("eslint");
const plugin=tools("eslint-plugin-obsidianmd").default;
const lint=new ESLint({
  overrideConfigFile:true,
  overrideConfig:[
    ...plugin.configs.recommended,
    {files:["**/*.ts"],languageOptions:{parserOptions:{projectService:true,tsconfigRootDir:process.cwd()}}},
  ],
});
const findings=await lint.lintFiles(["src/**/*.ts","manifest.json","package.json","LICENSE"]);
for (const name of ["manifest.json","package.json","LICENSE","src/main.ts"]) {
  if(!findings.some(f=>f.filePath===resolve(name))) throw Error("Did not check "+name);
}
let errors=0, warnings=0;
for(const file of findings) {
  errors+=file.errorCount;
  warnings+=file.warningCount;
  for (const item of file.messages) console.log(relative(process.cwd(),file.filePath),item.line,item.severity===2?"ERROR":"WARN",item.ruleId,item.message);
}
console.log("Files",findings.length,"Errors",errors,"Warnings",warnings);
if(errors)process.exitCode=1;
