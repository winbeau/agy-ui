<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI 圖示">

# AgyUI

**把 Antigravity 桌面版的介面，帶給你已經在用的 `agy` 命令列。**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#安裝)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[下載 macOS 版](https://github.com/winbeau/agy-ui/releases/latest)** · **[線上體驗](https://winbeau.github.io/agy-ui/)** · [在手機上使用](../remote.md) · [從原始碼建置](#從原始碼建置)

[English](../../README.md) · [简体中文](README.zh-CN.md) · 繁體中文 · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [Français](README.fr.md)

<img src="../images/zh/hero.webp" width="920" alt="AgyUI 裡一個正在執行 Swarm 的對話：對話中列出成員，側邊面板顯示目標、執行中的任務與討論串">

<sub>圖片顯示的都是內建的示範資料。</sub>

</div>

AgyUI 是 Google Antigravity CLI 的圖形介面。它會啟動你本機的官方 `agy`，用仿照 Antigravity 桌面版的介面顯示其中的對話、Swarm 和檔案。只要 `agy` 在終端機裡能用，AgyUI 就能用：不用再登入一次，不用註冊帳號，中間也沒有伺服器。

## 功能

| | |
|---|---|
| **對話** | `agy` 儲存的所有對話，依專案分組，可以搜尋。在這裡開始的對話可以到終端機裡繼續，反過來也行。 |
| **Swarm** | 執行中 Swarm 的概覽、訊息板、成員和關係圖，即時更新：誰在做什麼、誰卡住了、誰在等你。 |
| **側邊面板** | 以分頁檢視變更的檔案、檔案與產出物，使用終端機，或提出側邊問題。 |
| **檔案預覽** | Markdown、Word、Excel、PowerPoint、PDF、Notebook、HTML、CSV、圖片、音訊和影片，不用離開對話。 |
| **引用** | 在回答、文件或終端機裡選取文字，按 <kbd>⌘</kbd><kbd>L</kbd> 引用，按 <kbd>⌘</kbd><kbd>E</kbd> 在側邊提問。 |
| **側邊提問** | `/btw` 在獨立的分頁裡回答一個小問題，不會進入主要對話。 |
| **模型與額度** | 在同一個選單裡選擇模型和思考強度。側邊欄顯示剩餘額度。 |
| **其他裝置** | 透過自己的區域網路或 Tailscale 配對手機或另一台電腦。 |

介面有淺色和深色，支援八種語言。

<table>
<tr>
<td><img src="../images/zh/overview.webp" alt="概覽卡片列出面板、子代理、背景任務和產出物"></td>
<td><img src="../images/zh/files.webp" alt="在檔案分頁中開啟的實作計畫"></td>
</tr>
<tr>
<td align="center"><sub>對話概覽</sub></td>
<td align="center"><sub>檔案和產出物</sub></td>
</tr>
<tr>
<td><img src="../images/zh/board.webp" alt="深色主題下的 Swarm 訊息板"></td>
<td align="center"><img src="../images/zh/phone.webp" width="230" alt="手機上的同一個對話"></td>
</tr>
<tr>
<td align="center"><sub>Swarm 訊息板</sub></td>
<td align="center"><sub>手機上</sub></td>
</tr>
</table>

## 安裝

需要一台 Apple 晶片的 Mac，以及已經登入的 [Antigravity CLI](https://antigravity.google/)。在終端機裡執行一次 `agy` 就能確認。

1. 從[最新版本](https://github.com/winbeau/agy-ui/releases/latest)下載 **AgyUI-0.9.4.dmg**，打開後把 **AgyUI** 拖進**應用程式**。
2. 執行一次下面的命令。應用程式沒有經過 Apple 公證，不執行的話 macOS 會攔住第一次啟動：

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   也可以不用命令：先打開一次 AgyUI，再到**系統設定 › 隱私權與安全性 › 強制打開**下允許它。
3. 打開 AgyUI，你的專案和對話已經在裡面了。

目前沒有 Intel Mac、Windows 和 Linux 的版本。程式碼裡有這些平台的支援，但只在 Apple 晶片的 macOS 上測試過。

### 更新

AgyUI 會自動檢查新版本，並在右上角顯示「更新」。點一下就行：幾秒內換上新介面，任務照常執行；其餘部分等沒有任務執行時，或你結束時再換上。從 0.9.1 或更早的版本升級，需要再手動下載一次 dmg 並替換應用程式。

## 你的資料

- **你輸入什麼，`agy` 就收到什麼。** AgyUI 不加入任何提示詞、指令、工具或 MCP 伺服器。它唯一會自己發出的請求是自動產生標題，預設關閉，要你打開才會啟用。
- **登入由 `agy` 負責。** AgyUI 不讀取、不複製、不儲存你的憑證。
- **對話留在 `agy` 自己的位置，**也就是 `~/.gemini/antigravity-cli`。AgyUI 以唯讀方式開啟。刪除對話時會先請你確認，再呼叫 `agy` 自己的命令。
- **AgyUI 自己的檔案**在 `~/.agy-ui`：設定、搜尋索引和日誌。**設定 › 儲存空間**會顯示佔用的空間。用 `AGY_UI_HOME` 可以換位置。
- **不碰 Antigravity 桌面版。** 不顯示也不更動它的對話。

要移除 AgyUI，刪掉應用程式和 `~/.agy-ui` 就好，`agy` 不受影響。

## 快捷鍵

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | 新對話 |
| <kbd>⌘</kbd><kbd>K</kbd> | 搜尋對話和命令 |
| <kbd>⌘</kbd><kbd>B</kbd> | 顯示或隱藏側邊欄 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | 顯示或隱藏側邊面板 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | 概覽 |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | 引用選取的文字 / 在側邊提問 |

都可以在**設定 › 鍵盤**裡更改。在瀏覽器裡，新對話是 <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>。

## 不裝應用程式也能用

同樣的介面也能在瀏覽器裡執行，例如放在一台用 SSH 連線的機器上。先[從原始碼建置](#從原始碼建置)命令列程式，然後：

```bash
agy-ui serve --open
```

`agy-ui pair` 會印出配對其他裝置用的代碼。Tailscale、自己的 HTTPS 代理、無介面伺服器和手機通知，見[遠端存取](../remote.md)。

## 從原始碼建置

需要穩定版 Rust、Node.js 24 和 pnpm 10。

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# 桌面應用程式和 dmg，輸出在 target/release/bundle
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# 或者只建置命令列程式
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

程式碼裡的 crate 仍然叫 `verre-*`，沿用 AgyUI 所基於的專案的名稱。[CONTRIBUTING.md](../../CONTRIBUTING.md) 列出提交 pull request 之前要執行的檢查。

## 更多文件

[遠端存取](../remote.md) · [桌面應用程式](../desktop.md) · [架構](../ARCHITECTURE.md) · [介面](../UI.md) · [API](../API.md) · [Antigravity 說明](../agents/antigravity.md) · [安全性](../../SECURITY.md)

## 致謝

- EveningStudy 的 [Verre](https://github.com/EveningStudy/verre)。AgyUI 是它的分支，Rust 核心大部分來自 Verre。
- [T3 Code](https://github.com/pingdotgg/t3code)，部分介面元件來自它（MIT 授權），清單見 [THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md)。
- [Agent Client Protocol](https://agentclientprotocol.com)，`agy` 和 AgyUI 之間使用的協定。

AgyUI 是獨立專案，不是 Google 製作的，也沒有得到 Google 的認可或支援。Antigravity 和 Gemini 是 Google LLC 的商標。

## 授權

[MIT](../../LICENSE)
