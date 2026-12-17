# KotaraCal 发行指南 · Release guide

[GitHub](https://github.com/little-by/obsidian-kotaracal) · [Gitee](https://gitee.com/kotar/obsidian-kotaracal) · [版本说明 · Release notes](CHANGELOG.md)

本页供维护者打包和发布 Obsidian 插件。用户安装步骤见[使用说明](README.zh-CN.md)。Android 应用有独立的[构建与测试说明](https://github.com/little-by/obsidian-kotaracal/tree/main/android#构建与测试)。

This page covers packaging and publishing the Obsidian plugin. See the [user guide](README.md) for installation and the [Android project](https://github.com/little-by/obsidian-kotaracal/tree/main/android) for the separate mobile build.

## 生成文件 · Build

在项目根目录使用 Node.js 22。核对 `manifest.json`、`package.json`、`package-lock.json`、`versions.json` 和文档中的插件版本。Obsidian 插件 ID 为 `kotaracal`，本页示例版本为 `0.10.0`。

Use Node.js 22 in the project root. Check that the manifest, package, lockfile, compatibility map and documentation agree on the plugin version `0.10.0`. The Obsidian plugin ID is `kotaracal`.

```sh
npm ci
npm run release
```

脚本执行类型检查、插件和离线预览构建、模拟测试、打包及校验。插件包含可选的中国版滴答清单 Open API 接入，离线演示不包含该接口。GitHub Actions 也会构建并保存产物。发布脚本不会连接真实任务服务、推送代码或创建发行版。

The script type-checks, builds the plugin and offline demo, runs tests with simulated data and verifies the packages. The optional Dida365 Open API connector is included only in the plugin. GitHub Actions also saves build artifacts. Running the script does not contact task services, push code or publish a release.

## 发行附件 · Release assets

| `dist/` | 用途 | Purpose |
| --- | --- | --- |
| `main.js`, `manifest.json`, `styles.css` | 分别上传三个插件文件 | Attach the three plugin files individually |
| `kotaracal-0.10.0.zip` | 解压到笔记库的 `.obsidian/plugins/` 下 | Installable archive with the `kotaracal/` directory |
| `kotaracal-source-0.10.0.zip` | 插件源码、测试、文档和示例素材 | Plugin source, tests, documentation and sample assets |
| `preview.html` | 使用虚构任务的中英文离线演示 | Bilingual offline demo with fictional tasks |
| `SHA256SUMS.txt` | 上述文件的 SHA-256 校验值 | SHA-256 checksums for the files above |

在 `dist/` 中运行 `sha256sum -c SHA256SUMS.txt`，或在 PowerShell 中运行 `Get-FileHash -Algorithm SHA256 -LiteralPath kotaracal-0.10.0.zip` 并核对对应记录。将 ZIP 解压至空白测试库，验证启用插件、切换语言、离线新建任务和打开关联笔记。分别用专用测试清单验证滴答清单、CalDAV 和 WebDAV 的双向同步与冲突处理，确认本地任务不会被上传。

In `dist/`, run `sha256sum -c SHA256SUMS.txt` or compare the PowerShell `Get-FileHash` result for each asset with the corresponding line. Install the ZIP in an empty vault. Test language selection, offline task creation and linked notes. Test Dida365, CalDAV and WebDAV round trips and conflicts in separate test lists. Verify that local tasks stay offline.

## 公开前检查 · Before publishing

- **文件和身份**　检查 `git status --short`、`git diff --cached --stat`、提交历史和公开署名。只上传列出的附件。不要公开测试库、`.obsidian/`、`.test-output/`、`data.json`、快照、凭据、签名密钥、私人邮件或真实任务截图。
- **许可和素材**　核对自有代码的 [MIT 许可证](LICENSE)、[第三方声明](THIRD_PARTY_NOTICES.md)、图标、截图和其他素材的使用范围。遵守滴答清单开放平台协议，使用 KotaraCal 自己的名称和图标，说明兼容性并注明与滴答清单官方无隶属关系。仅使用获准公开的赞赏码，核对实际指向并检查图片元数据。
- **演示和反馈**　录制时用 `preview.html` 的虚构任务，隐藏通知、真实路径和账号资料。检查两个仓库的 Issues 入口，在发行说明中提供[权利反馈渠道](DISCLAIMER.md#权利反馈与侵权处理)。对核实的问题及时处理各平台的相关内容，证明材料应私下保管。

Review the staged files, commit history and public author identity. Upload only the listed files. Keep vaults, private notes, caches, snapshots, signing keys, credentials, correspondence and real task screenshots private.

Check the [MIT license](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md) and asset permissions. Follow the Dida365 platform agreement. Use KotaraCal’s own name and icon, describe compatibility and disclose that KotaraCal is independent and unaffiliated with Dida365. Verify the destinations and metadata of images intended for public support links. Record the demo with fictional data and hide personal details. Test both issue trackers and link to [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns) in the release notes.

## 同一份源码，两个发行页 · Prepare one release commit

**先确定这次公开的范围。** 这份仓库同时包含插件和独立 Android 应用。即使只上传插件附件，推送整个仓库也会公开 Android 源码及历史。发布 Android 构建前，请单独核对适用的开放平台协议及授权范围。对外只说明兼容性，使用 KotaraCal 的名称和图标，避免贴出私人往来或宣称官方背书。

**Decide what will be public.** A push exposes the repository’s history and Android sources even if the release only attaches plugin files. Check the platform terms for the independent app separately. Keep correspondence private and describe the integration factually.

1. 检查 `git status --short`、`git diff --cached` 和待推送的提交。将两份 README 的插件安装链接、演示链接和开发版措辞切换至 `0.10.0`，为 [CHANGELOG](CHANGELOG.md) 中本次发布的部分填入实际发布日期。Android 若仍在开发，保留它的独立状态。检查 [隐私说明](PRIVACY.zh-CN.md) 和 [支持渠道](DISCLAIMER.md)。
2. 只提交审核过的文件。在该提交的干净检出上运行 `npm ci`、`npm run release`。完整仓库还可运行 `node listing/stage.mjs`，整理七个附件至 `release-ready/0.10.0/plugin/`。发布文案可复制 [插件发行说明](https://github.com/little-by/obsidian-kotaracal/blob/main/listing/RELEASE-plugin.md) 的正文。单独的插件源码 ZIP 中没有维护者素材工具。
3. 核对本地与两个远端的分支、历史和同名标签。下列示例使用本项目的远端名 `github`、`gitee`。先通过凭据管理器登录相应平台，或使用已配置的 SSH 连接。若 Gitee 提示需要用户名，先完成认证，确保下方两个 fetch 均成功。不要在命令或远端 URL 中拼接口令。如果远端已有同名标签或分支有分歧，先核对目标提交。不要强制覆盖公开标签。

Update the installation links and release status for the component being published. Review the exact files and history. Test a clean checkout, then verify the two configured remotes and confirm the version is unused.

```sh
git status --short
git remote
git fetch --no-tags github
git fetch --no-tags gitee
git rev-parse HEAD
git log --oneline github/main..HEAD
git log --oneline gitee/main..HEAD
git tag --list 0.10.0
git ls-remote github refs/heads/main refs/tags/0.10.0
git ls-remote gitee refs/heads/main refs/tags/0.10.0
```

**以下命令会公开源码和标签。** 仅在确认本地 `main` 正好指向已测试的提交、两端可快进且标签空闲后执行。每一步成功再继续。最后三行输出的提交哈希应一致。使用 `0.10.0`，与清单的 `version` 完全相同，前面不加 `v`。

The following commands publish the reviewed main branch and a lightweight tag. Run them only once both remotes can fast-forward to the tested commit and the tag is available. Check the exit status after each command. The final three checks should identify one commit.

```sh
git tag 0.10.0 main
git push github main
git push gitee main
git push github refs/tags/0.10.0
git push gitee refs/tags/0.10.0
git rev-parse main
git ls-remote github refs/heads/main refs/tags/0.10.0
git ls-remote gitee refs/heads/main refs/tags/0.10.0
```

## GitHub 与 Gitee · Create both releases

| 平台 | 操作 |
| --- | --- |
| [GitHub 新建发行版](https://github.com/little-by/obsidian-kotaracal/releases/new) | 在 Releases → Draft a new release 选择已有标签 `0.10.0`。填写标题和双语说明，分别附上七个文件。将插件正式版设为 Latest，检查附件后点 Publish release。详见 [GitHub 指南](https://docs.github.com/zh/repositories/releasing-projects-on-github/managing-releases-in-a-repository)。 |
| [Gitee 发行版](https://gitee.com/kotar/obsidian-kotaracal/releases) | 进入「发行版 → 全部 → 创建发行版」，选择或填入同一标签，核对目标提交。使用相同标题、说明、附件，正式插件版取消「预览版本」，点「创建发行版」。详见 [Gitee 指南](https://help.gitee.com/repository/release/create)。 |
| 公开复查 | 退出登录访问两个发行页，下载附件并核对 SHA-256。尤其检查 `main.js`、`manifest.json`、`styles.css` 可单独下载。核对 `https://github.com/little-by/obsidian-kotaracal/releases/download/0.10.0/manifest.json` 与默认分支根目录版本一致。 |

On each platform create a public stable release using the existing `0.10.0` tag. Paste the release notes, attach the seven individual files, publish and verify the unauthenticated downloads. A Git push alone does not create these release pages.

### Android 0.3.0 测试版 · Optional Android test build

- 安卓应用独立编号 `0.3.0`、`versionCode 5`，最低 Android 8。检查签名连续性，在隔离设备和专用清单上验证安装、升级、离线编辑、口令保存和忘记、双向同步及冲突后，再决定是否公开。调试签名仅用于测试，正式分发要提前规划签名与升级路径。
- 在完整工程按 [Android 构建步骤](https://github.com/little-by/obsidian-kotaracal/tree/main/android#构建与测试) 生成并校验 APK 和源码包，再运行 `node listing/stage.mjs --android`。这会额外生成 `android-test/`，其中包含调试 APK、Android 源码 ZIP、单独命名的安卓预览和对应 SHA-256 文件。命名与插件附件互不冲突。
- 若同页提供测试包，追加 [Android 测试说明](https://github.com/little-by/obsidian-kotaracal/blob/main/listing/RELEASE-android.md) 并明确仅 APK 为测试版。若单独创建 `android-0.3.0` 发行版，标为预发布并保留插件版为最新正式版。插件市场只提交 Obsidian 插件。

Android is a separate, debug-signed test build. Check upgrade compatibility and real-device sync before distribution. Append the test notice and four Android files only if intended. A separate Android prerelease should leave the plugin as the latest stable release.

## 首次进入 Obsidian 社区目录 · Submit the plugin

1. **准备公开仓库。** 默认分支根目录保留 `README.md`、`LICENSE` 和 `manifest.json`。核对 `kotaracal` 尚可用，`0.10.0` 标签与发行版、清单一致，最低 Obsidian 版本为 `1.11.4`。目录从 GitHub Release 安装，Gitee 作为镜像。参阅 [提交说明](https://docs.obsidian.md/plugins/releasing/submit-plugin) 和 [插件要求](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)。
2. **关联账号。** 在 [Obsidian Community](https://community.obsidian.md) 用 Obsidian 账号登录，选择 Profile → GitHub → Connect，关联拥有该仓库的 GitHub 账号。确认公开显示名与可选的赞赏链接。参阅 [账号设置](https://docs.obsidian.md/community-directory/set-up-and-claim)。
3. **提交。** 在 Plugins → New plugin 填 `https://github.com/little-by/obsidian-kotaracal`，Owner 选自己。本人阅读并同意[开发者政策](https://docs.obsidian.md/community-directory/developer-policies)、确认维护责任后点击 Submit。首次提交直接使用该表单，无需手改社区插件列表。
4. **准备展示。** 在 Edit listing 填入 [英文介绍、分类和费用信息](https://github.com/little-by/obsidian-kotaracal/blob/main/listing/STORE.md)，上传自有图标。从 `listing/out/en/` 选桌面 1200 × 800 和移动 900 × 1600 图片，每组最多 5 张，每张最多 5 MB。移动图为插件窄屏模拟。保存并预览。赞赏为自愿，依赖必须付费服务时按[费用说明](https://docs.obsidian.md/community-directory/faq)核对 Optional payment。
5. **审核与公开。** 查看清单、附件、源码和构建一致性的检查结果。有错误时修改源码，递增版本并发布新的同名标签和附件。在条目菜单可用 Review branch 预检，或 Request review 重新检查。确认无阻断错误，点 Publish，待审核通过后在干净笔记库中从社区插件搜索 KotaraCal，安装并启用验证。后续版本沿用同一条目。参阅[条目管理](https://docs.obsidian.md/community-directory/manage-entry)。

Sign in, link GitHub, choose Plugins → New plugin and submit the GitHub URL under your own profile after reviewing the terms. Edit the listing, address review errors and publish. Verify installation from the community directory. Later updates use new versioned GitHub releases under the same entry.
