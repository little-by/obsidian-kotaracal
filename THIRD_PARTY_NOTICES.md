# KotaraCal · 第三方声明与许可

[使用说明](README.zh-CN.md) · [User guide](README.md) · [项目许可 · Project license](LICENSE)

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

Obsidian 提供插件运行环境、内置图标及密钥存储。默认插件仅支持连接用户指定的 CalDAV 或 WebDAV 服务器。项目许可不授予第三方产品、服务或商标的使用权。请参阅 [Obsidian 品牌指南](https://obsidian.md/brand)、对应服务器的条款和[隐私说明](PRIVACY.zh-CN.md)。源码保留旧版连接实现，相关服务另有[服务条款](https://www.dida365.com/tos)。涉及署名、许可或其他权利问题，请查看[权利反馈与侵权处理](DISCLAIMER.md#权利反馈与侵权处理)。

Obsidian provides the plugin runtime, built-in icons and secret storage. Optional sync in the default plugin uses a CalDAV or WebDAV server you specify. The project license grants no rights to third-party products, services or trademarks. See the [Obsidian brand guidelines](https://obsidian.md/brand), your server provider’s terms and the [privacy notice](PRIVACY.md). The original integration remains in the source and is subject to separate [service terms](https://www.dida365.com/tos). For attribution, licensing or other concerns, see [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns).
