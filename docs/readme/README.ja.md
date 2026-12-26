<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI icon">

# AgyUI

**お使いの `agy` コマンドラインのための、Antigravity アプリのインターフェース。**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#インストール)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[macOS 版をダウンロード](https://github.com/winbeau/agy-ui/releases/latest)** · **[ブラウザで試す](https://winbeau.github.io/agy-ui/)** · [スマートフォンから使う](../remote.md) · [ソースからビルド](#ソースからのビルド)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-Hant.md) · 日本語 · [한국어](README.ko.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [Français](README.fr.md)

<img src="../images/en/hero.webp" width="920" alt="AgyUI での、Swarm が動いている会話：会話内のメンバーと、サイドパネルのゴール・実行中のタスク・スレッド">

<sub>画像はすべて組み込みのデモデータです。</sub>

</div>

AgyUI は Google の Antigravity CLI のためのウィンドウです。お使いのマシンで公式の `agy` を起動し、その会話、Swarm、ファイルを Antigravity デスクトップアプリを模したインターフェースで表示します。ターミナルで `agy` が動くなら、AgyUI も動きます。二重のサインインも、アカウントも、間に入るサーバーもありません。

## できること

| | |
|---|---|
| **会話** | `agy` が保持するすべての会話を、プロジェクトごとにまとめて検索できます。ここで始めた会話をターミナルで続けることも、その逆もできます。 |
| **Swarm** | 実行中の Swarm の概要、ボード、メンバー、グラフをライブで更新：誰が何をしているか、誰が行き詰まっているか、誰があなたを必要としているかがわかります。 |
| **サイドパネル** | 変更されたファイルのレビュー、ファイルとアーティファクト、ターミナル、サイドの質問のためのタブ。 |
| **ファイルプレビュー** | Markdown、Word、Excel、PowerPoint、PDF、ノートブック、HTML、CSV、画像、音声、動画を、会話を離れずに表示。 |
| **引用** | 回答、ドキュメント、ターミナルのテキストを選択して <kbd>⌘</kbd><kbd>L</kbd> で引用、または <kbd>⌘</kbd><kbd>E</kbd> でサイドで質問。 |
| **サイドの質問** | `/btw` はすばやい質問に専用のタブで答えます。メインの会話には表示されません。 |
| **モデルとクォータ** | モデルとその思考レベルをひとつのメニューから選べます。サイドバーにクォータの残量が表示されます。 |
| **他のデバイス** | スマートフォンや 2 台目のコンピューターを、自宅のネットワークや Tailscale 経由でペアリングできます。 |

インターフェースはライトとダークの 2 テーマ、8 言語に対応しています。

<table>
<tr>
<td><img src="../images/en/overview.webp" alt="パネル、サブエージェント、バックグラウンドタスク、アーティファクトを並べた概要カード"></td>
<td><img src="../images/en/files.webp" alt="ファイルタブで開いた実装計画"></td>
</tr>
<tr>
<td align="center"><sub>会話の概要</sub></td>
<td align="center"><sub>ファイルとアーティファクト</sub></td>
</tr>
<tr>
<td><img src="../images/en/board.webp" alt="ダークテーマでの Swarm のメッセージボード"></td>
<td align="center"><img src="../images/en/phone.webp" width="230" alt="同じ会話をスマートフォンで"></td>
</tr>
<tr>
<td align="center"><sub>Swarm のボード</sub></td>
<td align="center"><sub>スマートフォンで</sub></td>
</tr>
</table>

## インストール

Apple シリコンの Mac と、サインイン済みの [Antigravity CLI](https://antigravity.google/) が必要です。確認するには、ターミナルで一度 `agy` を実行してください。

1. [最新リリース](https://github.com/winbeau/agy-ui/releases/latest) から **AgyUI-0.9.3.dmg** をダウンロードして開き、**AgyUI** を **Applications** にドラッグします。
2. 次のコマンドを一度実行します。このアプリは Apple の公証を受けていないため、実行しないと macOS が初回起動をブロックします：

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   コマンドを実行しない場合は、AgyUI を一度開き、**システム設定 › プライバシーとセキュリティ › このまま開く** で許可してください。
3. AgyUI を開きます。プロジェクトと会話はすでに表示されています。

Intel Mac、Windows、Linux 向けのビルドはまだありません。コードには対応が含まれていますが、テストされているのは Apple シリコンの macOS のみです。

### 更新

AgyUI は新しいバージョンを自動で確認し、右上に表示します。クリックは一度だけ。タスクを続けたまま数秒で新しい画面に切り替わり、残りは実行中のものがなくなったとき、または終了時に適用されます。0.9.1 以前からは、もう一度だけ dmg をダウンロードしてアプリを置き換えてください。

## データについて

- **入力した内容はそのまま `agy` に届きます。** AgyUI はプロンプト、指示、ツール、MCP サーバーを一切追加しません。AgyUI が自ら行える唯一のリクエストはタイトルの自動生成で、これは有効にするまでオフになっています。
- **サインインは `agy` のままです。** AgyUI は認証情報を読んだり、コピーしたり、保存したりしません。
- **会話は `agy` が保管している場所、`~/.gemini/antigravity-cli` に残ります。** AgyUI はそれを読み取り専用で開きます。会話の削除は、確認したうえで `agy` 自身のコマンドを実行します。
- **AgyUI 自身のファイル** は `~/.agy-ui` にあり、設定、検索インデックス、ログが含まれます。**設定 › ストレージ** で使用容量を確認できます。`AGY_UI_HOME` で別の場所に移動できます。
- **Antigravity デスクトップアプリには手を付けません。** その会話は表示も変更もされません。

AgyUI を削除するには、アプリと `~/.agy-ui` を削除します。`agy` には何も影響しません。

## ショートカット

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | 新しい会話 |
| <kbd>⌘</kbd><kbd>K</kbd> | 会話とコマンドを検索 |
| <kbd>⌘</kbd><kbd>B</kbd> | サイドバーの表示／非表示 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | サイドパネルの表示／非表示 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | 概要 |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | 選択範囲を引用／サイドで質問 |

すべてのショートカットは **設定 › キーボード** で変更できます。ブラウザーでは、新しい会話は <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd> です。

## アプリを使わない場合

同じインターフェースはブラウザーでも動作します。たとえば SSH で接続するマシンなどです。コマンドラインを [ソースからビルド](#ソースからのビルド) してから、次を実行します：

```bash
agy-ui serve --open
```

`agy-ui pair` は別のデバイスをペアリングするためのコードを表示します。[リモートアクセス](../remote.md) では、Tailscale、独自の HTTPS プロキシ、ヘッドレスサーバー、スマートフォンへの通知について説明しています。

## ソースからのビルド

安定版の Rust、Node.js 24、pnpm 10 が必要です。

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# デスクトップアプリとその dmg（target/release/bundle に出力）
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# コマンドラインだけをビルドする場合
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

クレート名は、AgyUI の元になったプロジェクトにちなんで今も `verre-*` です。プルリクエストの前に実行するチェックは [CONTRIBUTING.md](../../CONTRIBUTING.md) にまとめています。

## その他

[リモートアクセス](../remote.md) · [デスクトップアプリ](../desktop.md) · [アーキテクチャ](../ARCHITECTURE.md) · [インターフェース](../UI.md) · [API](../API.md) · [Antigravity のメモ](../agents/antigravity.md) · [セキュリティ](../../SECURITY.md)

## クレジット

- [Verre](https://github.com/EveningStudy/verre)（EveningStudy 作）。AgyUI はそのフォークであり、Rust コアの大部分は作者によるものです。
- [T3 Code](https://github.com/pingdotgg/t3code)：[THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md) に記載された MIT ライセンスのインターフェースコンポーネント。
- [Agent Client Protocol](https://agentclientprotocol.com)：`agy` と AgyUI がやり取りに使うプロトコル。

AgyUI は独立したプロジェクトです。Google によって制作、承認、サポートされているものではありません。Antigravity および Gemini は Google LLC の商標です。

## ライセンス

[MIT](../../LICENSE)
