# KotaraCal · 发行检查工具

[发行步骤](../RELEASING.md) · [专项检查](PREFLIGHT.md) · [变更记录](../CHANGELOG.md)

## 本地检查

在完整仓库根目录使用 Node 22.13 或更新的 22.x 版本。下列命令会构建插件、运行 [Obsidian 推荐规则](https://github.com/obsidianmd/eslint-plugin)并在本地整理发行附件。

```sh
npm ci
npm run release
npm install --prefix .test-output/shop --no-fund --no-audit --ignore-scripts eslint@9.39.5 eslint-plugin-obsidianmd@0.6.0 typescript-eslint@8.76.0 typescript@5.9.3
node listing/check.mjs
node listing/stage.mjs
```

按 [Android 构建步骤](../android/README.md#构建与测试) 完成测试和打包后，运行 `node listing/stage.mjs --android`，可将独立 Android 测试附件一并整理至 `release-ready/` 下的单独目录。整理脚本只复制清单内文件，并核对校验值。

## 隐私与发布

视频工程、录音、字幕、文案、截图与私人资料请保存在默认忽略的 `private-media/` 或 `private-drafts/` 内。提交前核对 `git status --short` 和 `git diff --cached --stat`。分享项目时请使用经审核的源码包，避免直接复制整个工作目录。

## Maintainer notes

Run the commands above from a full checkout. Keep recordings, artwork, draft copy and private data in the ignored directories. Review staged files before each commit. Git ignore rules do not protect an entire working folder shared outside Git.
