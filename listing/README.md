# KotaraCal · 上架与宣传素材

[发行步骤](../RELEASING.md) · [专项检查](PREFLIGHT.md) · [商店文案与视频演示](STORE.md) · [插件发行说明](RELEASE-plugin.md) · [可选 Android 测试说明](RELEASE-android.md)

**本目录供维护者使用。** 第一次提交时可直接复制 [STORE.md](STORE.md) 的英文简介和详情。下图是中文桌面组概览，正式提交请使用分开的原尺寸图片。

![KotaraCal 月历、任务详情、笔记双链、周历与同步设置的示例](desktop-preview.png)

## 选择文件

| 场合 | 使用内容 |
| --- | --- |
| GitHub 和 Gitee 的插件发行版 | `release-ready/0.10.0/plugin/` 的 7 个文件。用 [插件说明](RELEASE-plugin.md) 首行作标题，其余作正文。 |
| 单独列出的安卓测试包 | 确定公开时再追加 `release-ready/0.10.0/android-test/` 的 4 个附件和[安卓段落](RELEASE-android.md)。 |
| Obsidian 社区目录 | 运行下方命令后打开 `out/index.html` 选图。推荐 `out/en/desktop/` 和 `out/en/mobile/` 各 5 张，使用 `out/logo.png` 或 `out/logo.svg`。 |
| 中文教程、仓库配图 | `out/zh/desktop/`、`out/zh/mobile/` 和 [中文文案](STORE.md#简体中文)。二维码留在 README 末尾，演示用虚构数据。 |

`KotaraCal-0.10.0-media.zip` 内含 20 张 PNG、两种格式的图标、本地画廊、双语文案和校验文件。解压后直接打开 `index.html`。图示取自插件组件和演示宿主，笔记示例提取生成的双链，移动画面为窄屏模拟。未使用真实笔记库或独立 Android 应用截图。请按[官方图片限制](https://docs.obsidian.md/community-directory/manage-entry)选择一套语言，避免中英文重复占用同一展示位。

## 本地重建

从完整 Git 仓库根目录运行。用 Node 22.13 或更新的 22.x，预装 Chrome 或 Chromium。`CHROME_PATH` 可覆盖默认 Windows Chrome 路径。截图与规则检查的依赖仅安装在忽略目录。

```sh
npm ci
npm run release
npm install --prefix .test-output/shop --no-fund --no-audit --ignore-scripts playwright-core@1.66.0 eslint@9.39.5 eslint-plugin-obsidianmd@0.6.0 typescript-eslint@8.76.0 typescript@5.9.3
node listing/check.mjs
node listing/render.mjs
node listing/stage.mjs
```

按 [Android 构建步骤](../android/README.md#构建与测试) 完成测试、构建和 `node android/package.mjs` 后，可再运行 `node listing/stage.mjs --android`。整理脚本会校验源文件及构建校验值，只复制清单内文件，安卓预览重命名后重新计算校验值。修改代码或随包文档后须重新构建。生成目录和压缩包均不随 Git 提交。

## Maintainer notes

Run the commands above in the complete repository. The linter uses the [recommended Obsidian rules](https://github.com/obsidianmd/eslint-plugin). The offline gallery contains fictional data in English and Chinese. Its narrow layout simulates the Obsidian plugin. Use one language per gallery and keep the standalone Android test package separate. Staging checksums and preparing files are local operations. Follow the [release guide](../RELEASING.md) for publication.
