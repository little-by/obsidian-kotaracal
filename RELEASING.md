# KotaraCal 发行指南 · Release guide

[GitHub](https://github.com/little-by/obsidian-kotaracal) · [Gitee](https://gitee.com/kotar/obsidian-kotaracal) · [版本说明 · Release notes](CHANGELOG.md)

本页供维护者打包和发布 Obsidian 插件。用户安装步骤见[使用说明](README.zh-CN.md)。Android 应用有独立的[构建与测试说明](https://github.com/little-by/obsidian-kotaracal/tree/main/android#构建与测试)。

This page covers packaging and publishing the Obsidian plugin. See the [user guide](README.md) for installation and the [Android project](https://github.com/little-by/obsidian-kotaracal/tree/main/android) for the separate mobile build.

## 生成文件 · Build

在项目根目录使用 Node.js 22。核对 `manifest.json`、`package.json`、`package-lock.json`、`versions.json` 和文档中的插件版本。Obsidian 插件 ID 为 `kotaracal`，待发布版本为 `0.10.0`。

Use Node.js 22 in the project root. Check that the manifest, package, lockfile, compatibility map and documentation agree on the upcoming plugin version `0.10.0`. The Obsidian plugin ID is `kotaracal`.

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

## 发布到两个仓库 · Publish to both repositories

1. 在两个平台核对 `main` 的提交哈希与已构建并测试的提交一致。若有差异，先核查提交内容。
2. 在这份提交上创建同名标签 `0.10.0`，标签与 `manifest.json` 的版本一致，不加 `v`。若标签已存在，先确认其目标提交。
3. 在 GitHub 和 Gitee 上根据该标签分别创建发行版，使用同一份[版本说明](CHANGELOG.md)和上表中的同一组校验过的文件。发布后从用户视角检查两个页面的链接、附件及校验值。

Compare both remote `main` branches with the exact commit you tested. Resolve differences before publishing.

```sh
git rev-parse HEAD
git ls-remote https://github.com/little-by/obsidian-kotaracal.git refs/heads/main
git ls-remote https://gitee.com/kotar/obsidian-kotaracal.git refs/heads/main
```

Tag that commit as `0.10.0` on both platforms, using the exact manifest version without a leading `v`. If the tag exists, check its target first. Create a release from the tag on each host with the same [release notes](CHANGELOG.md) and verified assets. Check the public links, downloads and checksums afterward.
