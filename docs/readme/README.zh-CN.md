<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI 图标">

# AgyUI

**把 Antigravity 桌面版的界面，带给你已经在用的 `agy` 命令行。**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#安装)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[下载 macOS 版](https://github.com/winbeau/agy-ui/releases/latest)** · **[在线体验](https://winbeau.github.io/agy-ui/)** · [在手机上使用](../remote.md) · [从源码构建](#从源码构建)

[English](../../README.md) · 简体中文 · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [Français](README.fr.md)

<img src="../images/zh/hero.webp" width="920" alt="AgyUI 里一个正在运行 Swarm 的对话：对话中列出成员，侧边面板显示目标、运行中的任务和讨论串">

<sub>图片展示的都是内置的演示数据。</sub>

</div>

AgyUI 是 Google Antigravity CLI 的图形界面。它启动你本机的官方 `agy`，用仿照 Antigravity 桌面版的界面显示其中的对话、Swarm 和文件。只要 `agy` 在终端里能用，AgyUI 就能用：不用再登录一次，不用注册账号，中间也没有服务器。

## 功能

| | |
|---|---|
| **对话** | `agy` 保存的所有对话，按项目分组，可以搜索。在这里开始的对话可以到终端里继续，反过来也行。 |
| **Swarm** | 概览、消息板、成员和关系图，实时更新：谁在做什么、谁卡住了、谁在等你。 |
| **侧边面板** | 用标签页查看改动、文件和产物，使用终端，或者提侧边问题。 |
| **文件预览** | Markdown、Word、Excel、PowerPoint、PDF、Notebook、HTML、CSV、图片、音频和视频，不用离开对话。 |
| **引用** | 在回答、文档或终端里选中文字，按 <kbd>⌘</kbd><kbd>L</kbd> 引用，按 <kbd>⌘</kbd><kbd>E</kbd> 在侧边提问。 |
| **侧边提问** | `/btw` 在单独的标签页里回答一个小问题，不会进入主对话。 |
| **模型和额度** | 在一个菜单里选模型和思考强度。侧边栏显示剩余额度。 |
| **其他设备** | 通过自己的局域网或 Tailscale 配对手机或另一台电脑。 |

界面有浅色和深色，支持八种语言。

<table>
<tr>
<td><img src="../images/zh/overview.webp" alt="概览卡片列出面板、子代理、后台任务和产物"></td>
<td><img src="../images/zh/files.webp" alt="在文件标签页中打开的实施计划"></td>
</tr>
<tr>
<td align="center"><sub>对话概览</sub></td>
<td align="center"><sub>文件和产物</sub></td>
</tr>
<tr>
<td><img src="../images/zh/board.webp" alt="深色主题下的 Swarm 消息板"></td>
<td align="center"><img src="../images/zh/phone.webp" width="230" alt="手机上的同一个对话"></td>
</tr>
<tr>
<td align="center"><sub>Swarm 消息板</sub></td>
<td align="center"><sub>手机上</sub></td>
</tr>
</table>

## 安装

需要一台 Apple 芯片的 Mac，以及已经登录的 [Antigravity CLI](https://antigravity.google/)。在终端里运行一次 `agy` 就能确认。

1. 从[最新版本](https://github.com/winbeau/agy-ui/releases/latest)下载 **AgyUI-0.9.3.dmg**，打开后把 **AgyUI** 拖进**应用程序**。
2. 运行一次下面的命令。应用没有经过 Apple 公证，不运行的话 macOS 会拦住第一次启动：

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   也可以不用命令：先打开一次 AgyUI，再到**系统设置 › 隐私与安全性**里点**仍要打开**。
3. 打开 AgyUI，你的项目和对话已经在里面了。

目前没有 Intel Mac、Windows 和 Linux 的安装包。代码里有这些平台的支持，但只在 Apple 芯片的 macOS 上测试过。

### 更新

AgyUI 会自动检查新版本，并在右上角显示“更新”。点一下就行：几秒内换上新界面，任务照常运行；其余部分等没有任务运行时，或你退出时再换上。从 0.9.1 或更早的版本升级，需要再手动下载一次 dmg 并替换应用。

## 你的数据

- **你输入什么，`agy` 就收到什么。** AgyUI 不添加任何提示词、指令、工具或 MCP 服务器。它唯一会自己发出的请求是自动生成标题，默认关闭，要你打开才会用。
- **登录由 `agy` 负责。** AgyUI 不读取、不复制、不保存你的凭据。
- **对话留在 `agy` 自己的位置**，也就是 `~/.gemini/antigravity-cli`。AgyUI 只读打开。删除对话时会先请你确认，再调用 `agy` 自己的命令。
- **AgyUI 自己的文件**在 `~/.agy-ui`：设置、搜索索引和日志。**设置 › 存储**里能看到占用的空间。用 `AGY_UI_HOME` 可以换位置。
- **不碰 Antigravity 桌面版。** 不显示也不改动它的对话。

要卸载 AgyUI，删掉应用和 `~/.agy-ui` 就行，`agy` 不受影响。

## 快捷键

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | 新建对话 |
| <kbd>⌘</kbd><kbd>K</kbd> | 搜索对话和命令 |
| <kbd>⌘</kbd><kbd>B</kbd> | 显示或隐藏侧边栏 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | 显示或隐藏侧边面板 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | 概览 |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | 引用选中的文字 / 在侧边提问 |

都可以在**设置 › 键盘**里改。在浏览器里，新建对话是 <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>。

## 不装应用也能用

同样的界面也能在浏览器里运行，比如放在一台用 SSH 连接的机器上。先[从源码构建](#从源码构建)命令行程序，然后：

```bash
agy-ui serve --open
```

`agy-ui pair` 会给出配对其他设备用的代码。Tailscale、自己的 HTTPS 代理、无界面服务器和手机通知，见[远程访问](../remote.md)。

## 从源码构建

需要稳定版 Rust、Node.js 24 和 pnpm 10。

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# 桌面应用和 dmg，输出在 target/release/bundle
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# 或者只构建命令行程序
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

代码里的 crate 仍然叫 `verre-*`，沿用 AgyUI 所基于的项目的名字。提交 pull request 之前要跑哪些检查，见 [CONTRIBUTING.md](../../CONTRIBUTING.md)。

## 更多文档

[远程访问](../remote.md) · [桌面应用](../desktop.md) · [架构](../ARCHITECTURE.md) · [界面](../UI.md) · [API](../API.md) · [Antigravity 说明](../agents/antigravity.md) · [安全](../../SECURITY.md)

## 致谢

- EveningStudy 的 [Verre](https://github.com/EveningStudy/verre)。AgyUI 是它的分支，Rust 核心大部分来自 Verre。
- [T3 Code](https://github.com/pingdotgg/t3code)，部分界面组件来自它（MIT 许可），清单见 [THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md)。
- [Agent Client Protocol](https://agentclientprotocol.com)，`agy` 和 AgyUI 之间使用的协议。

AgyUI 是独立项目，不是 Google 制作的，也没有得到 Google 的认可或支持。Antigravity 和 Gemini 是 Google LLC 的商标。

## 许可证

[MIT](../../LICENSE)
