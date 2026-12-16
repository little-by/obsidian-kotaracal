# 发布 KotaraCal · Release guide

## 发布前核对 · Before publishing

**区分发布文件。** `preview.html` 使用虚构数据，可单独演示。0.8.1 的默认安装包提供本地清单和可选的 CalDAV、WebDAV 同步。旧版滴答清单连接已停用，代码仍保留在仓库和插件源码包中。发布仓库或源码包会同时公开这部分实现。Android 应用独立构建和分发，不在本页的插件附件中。

**发布前核查。** 在干净的库里测试默认安装包，再用虚构数据模拟旧版本升级。核对旧连接的入口、凭据读取和联网请求均已停用。检查发行目录，避免混入旧版附件或私人构建。公开旧接入代码或另行演示联网流程前，建议按相关[服务条款](https://www.dida365.com/tos)核实适用条件。未收到回复时请勿声称已获许可。详见[免责声明](DISCLAIMER.md)。

**Review the files separately.** The standalone demo uses fictional data. The default 0.8.1 installation supports local lists and optional CalDAV and WebDAV sync. The Dida365 connection is disabled. Publishing the repository or plugin source archive still shares the original implementation. The Android app has its own build and distribution.

Test a clean installation and a sample upgrade. Check that the earlier connection is hidden and that the plugin neither reads its credentials nor makes requests to that service. Keep older artifacts and private builds out of the release. Before publishing the old integration’s code or recording its workflow, check the [service terms](https://www.dida365.com/tos) and relevant permissions. Silence does not indicate approval. See the [disclaimer](DISCLAIMER.md).

## 权利与素材核对 · Rights checklist

1. 逐项核对依赖、图标、截图、字体、音乐和视频素材的来源、署名及使用范围。保留许可凭据，公开文件仅附必要声明。存疑的素材先替换为原创或明确可用的版本。
2. 发布前检查两个仓库的 Issues 入口、通知和维护者权限，在发行说明中链接本版本的[权利反馈与侵权处理](DISCLAIMER.md#权利反馈与侵权处理)。确认 B 站简介中有可用的反馈方式。不要公开私人授权邮件、证明、口令或真实笔记。
3. 收到反馈后记录版本、位置和涉及的发布渠道，必要时先暂停展示。核实后及时处理受影响的仓库、发行附件、社区目录、预览页和视频，并回复处理结果。不要将敏感投诉材料复制到公开记录中。

Check licensing, attribution and permitted uses for every asset. Test Issues and notifications on both repositories. Link the release to [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns) and provide a working contact route in video descriptions. Keep permissions and evidence private. Review affected versions, pause distribution when appropriate, update all channels under your control and reply to the reporter.

## 中文

建议仓库名为 `obsidian-kotaracal`，GitHub 和 Gitee 共用一份代码和版本标签。插件目录名固定为 `dida-calendar`。

1. 在 Node.js 22 环境运行 `npm ci` 和 `npm run release`。脚本会运行类型检查、构建、离线测试和打包校验。GitHub 工作流也会执行这些检查并保存构建产物。Gitee 可直接使用同一套 npm 命令。
2. 提交前请检查 `git status --short`、`git diff --cached --stat` 和待发布的提交历史。仅提交源码、测试、文档、示例截图和构建配置。不要提交个人笔记、测试库、`.obsidian/`、`.test-output/`、`data.json`、恢复快照、口令或真实任务截图。请确认授权邮件草稿和回信留在仓库外。检查 Git 提交署名及邮箱是否适合公开。
3. 在两个平台创建空仓库。把下方地址中的 `OWNER` 分别替换成对应的用户名或组织名。确认暂存内容、提交并推送同一版本。首次发布使用 `0.8.1`。后续发布请先更新 `manifest.json`、`package.json`、`package-lock.json`、`versions.json`、两份 README、隐私说明、免责声明、发布指南和更新日志。
4. 在两个平台为同一标签新建发行版，复制 [CHANGELOG.md](CHANGELOG.md) 对应版本的说明，并分别上传下面列出的文件。用另一个空库验证安装，检查插件启用、切换语言和离线新建任务。发布脚本不会推送代码、创建远端仓库或访问真实任务服务。

## English

Use Node.js 22. Run `npm ci`, then `npm run release`. GitHub Actions builds and checks the same files. The npm commands work independently of the hosting platform. Check staged changes, commit history and the public Git author identity. Keep vaults, credentials, caches, backups, correspondence, logs and screenshots of real tasks private.

For the first release, create two empty repositories and replace each `OWNER` below with the corresponding account or organization. Use one commit and tag on both hosts. For later versions, update the manifest, package and lockfile, compatibility map, both READMEs, both privacy notices, disclaimer, release guide and changelog before building. Publish the same verified files and [release notes](CHANGELOG.md) on both hosts. Test offline installation in a clean vault first.

## 录制教程 · Recording a demo

用离线预览和虚构任务录制。关闭系统通知，检查画面中是否有真实路径、个人资料或访问口令。使用自制或取得相应许可的配乐和封面。在简介中说明 KotaraCal 是独立开发的第三方插件，并按 [B 站创作声明要求](https://www.bilibili.com/opus/1208869908996161576)如实标注视频内容。

Record the offline preview with fictional tasks. Hide notifications, personal paths and credentials. Use your own or licensed music and cover art, identify KotaraCal as an independent plugin and follow the platform’s content labeling rules.

## 首次推送 · First push

Run these commands only after reviewing the staged source files. The two remote names are local to this repository.

```sh
git status --short
git diff --cached --stat
git commit -m "Release KotaraCal 0.8.1"
git tag 0.8.1
git remote add github https://github.com/OWNER/obsidian-kotaracal.git
git remote add gitee https://gitee.com/OWNER/obsidian-kotaracal.git
git push -u github main
git push github 0.8.1
git push gitee main
git push gitee 0.8.1
```

## 发行附件 · Release assets

For plugin releases, follow the [Obsidian sample plugin release instructions](https://github.com/obsidianmd/obsidian-sample-plugin). Use the exact manifest version as the tag, without a leading `v`. Keep `manifest.json` at the repository root and attach the three plugin files individually alongside the ZIP.

| `dist/` | 用途 | Purpose |
| --- | --- | --- |
| `main.js`, `manifest.json`, `styles.css` | 分别上传的插件文件 | Individual plugin assets |
| `dida-calendar-0.8.1.zip` | 解压到库的 `.obsidian/plugins/` | Installable archive with the plugin directory |
| `kotaracal-source-0.8.1.zip` | 含旧接入代码的插件源码和测试 | Plugin source and tests, including the legacy integration |
| `preview.html` | 中英文离线体验 | Bilingual offline demo |
| `SHA256SUMS.txt` | 逐个核验以上文件 | SHA-256 checksums for these assets |

Inside `dist/`, run `sha256sum -c SHA256SUMS.txt` or compare the output of `Get-FileHash -Algorithm SHA256 -LiteralPath dida-calendar-0.8.1.zip` with the matching checksum.
