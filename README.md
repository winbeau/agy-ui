<div align="center">

<img src="apps/desktop/icon.png" width="128" alt="AgyUI icon">

# AgyUI

**The Antigravity app's interface, for the `agy` command line you already use.**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#install)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](LICENSE)

**[Download for macOS](https://github.com/winbeau/agy-ui/releases/latest)** · **[Try it in the browser](https://winbeau.github.io/agy-ui/)** · [Use it from a phone](docs/remote.md) · [Build from source](#build-from-source)

English · [简体中文](docs/readme/README.zh-CN.md) · [繁體中文](docs/readme/README.zh-Hant.md) · [日本語](docs/readme/README.ja.md) · [한국어](docs/readme/README.ko.md) · [Español](docs/readme/README.es.md) · [Deutsch](docs/readme/README.de.md) · [Français](docs/readme/README.fr.md)

<img src="docs/images/en/hero.webp" width="920" alt="A conversation in AgyUI with a swarm at work: the members in the conversation, and goal, running tasks and threads in the side panel">

<sub>All pictures show built-in demo data.</sub>

</div>

AgyUI is a window over Google's Antigravity CLI. It starts the official `agy` on your machine and shows its conversations, swarms and files in an interface modelled on the Antigravity desktop app. If `agy` works in your terminal, AgyUI works: there is no second sign-in, no account and no server in between.

## What it does

| | |
|---|---|
| **Conversations** | Every conversation `agy` keeps, grouped by project and searchable. Start one here and continue it in the terminal, or the other way round. |
| **Swarms** | Overview, Board, Members and Graph of a running swarm, updated live: who works on what, who is stuck and who needs you. |
| **Side panel** | Tabs for review of changed files, files and artifacts, a terminal, and side questions. |
| **File preview** | Markdown, Word, Excel, PowerPoint, PDF, notebooks, HTML, CSV, images, audio and video, without leaving the conversation. |
| **Quotes** | Select text in an answer, a document or the terminal and press <kbd>⌘</kbd><kbd>L</kbd> to quote it, or <kbd>⌘</kbd><kbd>E</kbd> to ask about it on the side. |
| **Side questions** | `/btw` answers a quick question in its own tab. The main conversation never sees it. |
| **Models and quota** | Pick the model and its thinking level in one menu. The sidebar shows what is left of your quota. |
| **Other devices** | Pair a phone or a second computer over your own network or Tailscale. |

The interface comes in light and dark and in eight languages.

<table>
<tr>
<td><img src="docs/images/en/overview.webp" alt="The overview card lists panels, subagents, background tasks and artifacts"></td>
<td><img src="docs/images/en/files.webp" alt="An implementation plan open in the Files tab"></td>
</tr>
<tr>
<td align="center"><sub>Overview of a conversation</sub></td>
<td align="center"><sub>Files and artifacts</sub></td>
</tr>
<tr>
<td><img src="docs/images/en/board.webp" alt="The message board of a swarm in the dark theme"></td>
<td align="center"><img src="docs/images/en/phone.webp" width="230" alt="The same conversation on a phone"></td>
</tr>
<tr>
<td align="center"><sub>The board of a swarm</sub></td>
<td align="center"><sub>On a phone</sub></td>
</tr>
</table>

## Install

You need a Mac with Apple silicon and the [Antigravity CLI](https://antigravity.google/), signed in. To check, run `agy` in a terminal once.

1. Download **AgyUI-0.9.5.dmg** from the [latest release](https://github.com/winbeau/agy-ui/releases/latest), open it and drag **AgyUI** into **Applications**.
2. Run this once. The app is not notarized by Apple, so macOS blocks its first launch otherwise:

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   Without the command, open AgyUI once and then allow it under **System Settings › Privacy & Security › Open Anyway**.
3. Open AgyUI. Your projects and conversations are already there.

There are no builds for Intel Macs, Windows or Linux yet. The code has support for them, but only macOS on Apple silicon has been tested.

### Updating

AgyUI looks for a new version by itself and offers it in the top right corner. One click is enough: the new interface appears within seconds while your tasks go on, and the rest takes over once nothing is running or when you quit. Coming from 0.9.1 or older, download the dmg once more and replace the app.

## Your data

- **What you type is what `agy` receives.** AgyUI adds no prompts, instructions, tools or MCP servers. The one request it can make by itself is an automatic title, and that is off until you turn it on.
- **Sign-in stays with `agy`.** AgyUI never reads, copies or stores your credentials.
- **Conversations stay where `agy` keeps them,** in `~/.gemini/antigravity-cli`. AgyUI opens them read-only. Deleting a conversation runs `agy`'s own command, after a confirmation.
- **AgyUI's own files** are in `~/.agy-ui`: settings, the search index and logs. **Settings › Storage** shows how much space they take. `AGY_UI_HOME` moves them elsewhere.
- **The Antigravity desktop app is left alone.** Its conversations are not shown and not changed.

To remove AgyUI, delete the app and `~/.agy-ui`. Nothing of `agy` is affected.

## Shortcuts

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | New conversation |
| <kbd>⌘</kbd><kbd>K</kbd> | Search conversations and commands |
| <kbd>⌘</kbd><kbd>B</kbd> | Show or hide the sidebar |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | Show or hide the side panel |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | Overview |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | Quote the selection / ask about it on the side |

All of them can be changed under **Settings › Keyboard**. In a browser, a new conversation is <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>.

## Without the app

The same interface also runs in a browser, for example on a machine you reach over SSH. Build the command line [from source](#build-from-source), then:

```bash
agy-ui serve --open
```

`agy-ui pair` prints a code for pairing another device. [Remote access](docs/remote.md) covers Tailscale, your own HTTPS proxy, a headless server and phone notifications.

## Build from source

You need stable Rust, Node.js 24 and pnpm 10.

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# The desktop app and its dmg, in target/release/bundle
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# Or only the command line
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

The crates are still called `verre-*`, after the project AgyUI comes from. [CONTRIBUTING.md](CONTRIBUTING.md) lists the checks to run before a pull request.

## More

[Remote access](docs/remote.md) · [Desktop app](docs/desktop.md) · [Architecture](docs/ARCHITECTURE.md) · [Interface](docs/UI.md) · [API](docs/API.md) · [Antigravity notes](docs/agents/antigravity.md) · [Security](SECURITY.md)

## Credits

- [Verre](https://github.com/EveningStudy/verre) by EveningStudy. AgyUI is a fork of it, and the Rust core is largely theirs.
- [T3 Code](https://github.com/pingdotgg/t3code), for MIT-licensed interface components listed in [THIRD_PARTY_NOTICES.md](apps/web/THIRD_PARTY_NOTICES.md).
- [Agent Client Protocol](https://agentclientprotocol.com), which `agy` and AgyUI speak to each other.

AgyUI is an independent project. It is not made, endorsed or supported by Google. Antigravity and Gemini are trademarks of Google LLC.

## License

[MIT](LICENSE)
