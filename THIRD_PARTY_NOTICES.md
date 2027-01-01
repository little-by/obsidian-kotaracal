# KotaraCal · 第三方声明与许可

[使用说明](README.zh-CN.md) · [User guide](README.md) · [项目许可 · Project license](LICENSE)

## 学术日历数据 · Submission calendar data

分类依据 [CCF 第七版目录](https://www.ccf.org.cn/Academic_Evaluation/By_category/2026-03-31/870181.shtml)。会议时间来自 [CCFDDL](https://github.com/ccfddl/ccf-deadlines)、会议官网及[征稿存档](src/ccf-official.json)。[期刊资料](src/ccf-journals.json)来自出版方、学会、编辑部和客座编辑的公开征稿通知。具体来源见各条目链接。KotaraCal 独立开发，与上述机构无隶属关系。

Venue rankings follow CCF's seventh edition. Conference dates draw on CCFDDL, organizers and [archived calls](src/ccf-official.json). [Journal entries](src/ccf-journals.json) cite publishers, professional societies, editorial boards and guest editors. KotaraCal is independent of these organizations.

CCFDDL data · Copyright (c) 2021 CCFDDL · [MIT license](https://github.com/ccfddl/ccf-deadlines/blob/main/LICENSE). The full notice is included in `main.js` and reproduced here.

```text
MIT License

Copyright (c) 2021 CCFDDL

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 随包组件 · Bundled dependency

插件的 `main.js` 和独立预览页 `preview.html` 使用 [yaml](https://eemeli.org/yaml/) 2.9.1 解析和写入 Markdown 属性。构建时，两份文件都保留了下列 ISC 许可原文。

The plugin and standalone preview bundle [yaml](https://eemeli.org/yaml/) 2.9.1 to parse and write Markdown properties. Both `main.js` and `preview.html` include the following ISC notice.

```text
Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## 构建与测试 · Build and test tools

以下是开发环境直接依赖。安装包不包含这些工具。直接及间接依赖的版本与许可元数据见 [package-lock.json](package-lock.json)。

These direct development dependencies are used outside the installed plugin. See [package-lock.json](package-lock.json) for the resolved versions and license metadata of direct and transitive packages.

| 组件 · Dependency | 用途 · Use | 许可 · License |
| --- | --- | --- |
| `obsidian`, `@types/node`, `@types/jsdom` | 类型声明 · Type declarations | MIT |
| `typescript` | 类型检查 · Type checking | Apache-2.0 |
| `esbuild` | 插件与预览页打包 · Bundling the plugin and demo | MIT |
| `tsx`, `jsdom` | 离线测试 · Offline tests | MIT |
| `fflate` | 生成和校验 ZIP · Creating and checking release archives | MIT |

## 运行环境与外部服务 · Host and external services

KotaraCal 的自有代码按 [MIT 许可证](LICENSE) 提供。该许可不授予第三方产品、服务或商标的使用权。

Obsidian 提供插件运行环境、内置图标和密钥存储。插件按清单直连滴答清单 Open API 或用户指定的 CalDAV、WebDAV 服务器。启用滴答清单同步需自行提供个人 API 口令。KotaraCal 与滴答清单官方无隶属或合作关系。使用相关服务时请遵守对应的服务条款及开放平台协议。参阅 [Obsidian 品牌指南](https://obsidian.md/brand)、[滴答清单开放平台](https://developer.dida365.com/)、[滴答清单服务条款](https://www.dida365.com/tos)和[隐私说明](PRIVACY.zh-CN.md)。

Android 应用单独构建，使用系统 WebView 和 Android 平台接口。Android 0.4.0 测试版可按清单手动连接中国版滴答清单 Open API、CalDAV 或 WebDAV。滴答清单接入使用用户本人的个人口令，同样适用上述平台条款与独立性声明。JDK、Android SDK 和 JVM 测试使用的 Android JSON 库仅用于开发，APK 不打包这些工具。有关署名、许可或其他权利问题，请查看[权利反馈与侵权处理](DISCLAIMER.md#权利反馈与侵权处理)。

The [MIT license](LICENSE) covers KotaraCal’s own code. It grants no rights to third-party products, services or trademarks.

Obsidian provides the plugin runtime, built-in icons and secret storage. Each synced list connects directly to the Dida365 Open API or to the CalDAV or WebDAV server you choose. Dida365 sync requires your own personal API token. KotaraCal has no affiliation or partnership with Dida365. Follow the applicable service terms and developer platform agreements. See the [Obsidian brand guidelines](https://obsidian.md/brand), [Dida365 developer platform](https://developer.dida365.com/), [Dida365 service terms](https://www.dida365.com/tos) and [privacy notice](PRIVACY.md).

The separately built Android app uses the system WebView and Android platform APIs. The Android 0.4.0 test build supports manual per-list sync with the Dida365 Open API in China, CalDAV or WebDAV. The same service terms and non-affiliation notice apply to Android. Dida365 users supply their own personal tokens. The JDK, Android SDK and Android JSON library for JVM tests are development tools excluded from the APK. For attribution, licensing or other concerns, see [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns).
