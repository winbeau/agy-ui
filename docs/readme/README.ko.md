<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI icon">

# AgyUI

**이미 사용하는 `agy` 명령줄을 위한 Antigravity 앱 인터페이스.**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#설치)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[macOS용 다운로드](https://github.com/winbeau/agy-ui/releases/latest)** · **[브라우저에서 체험](https://winbeau.github.io/agy-ui/)** · [휴대폰에서 사용하기](../remote.md) · [소스에서 빌드](#소스에서-빌드)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md) · 한국어 · [Español](README.es.md) · [Deutsch](README.de.md) · [Français](README.fr.md)

<img src="../images/en/hero.webp" width="920" alt="Swarm이 작업 중인 AgyUI 대화: 대화 안의 멤버, 그리고 사이드 패널의 목표, 실행 중인 작업과 스레드">

<sub>모든 그림은 내장된 데모 데이터를 보여 줍니다.</sub>

</div>

AgyUI는 Google의 Antigravity CLI를 보여 주는 창입니다. 사용자의 컴퓨터에서 공식 `agy`를 실행하고, 그 대화와 Swarm, 파일을 Antigravity 데스크톱 앱을 본뜬 인터페이스로 보여 줍니다. 터미널에서 `agy`가 동작한다면 AgyUI도 동작합니다. 추가 로그인도, 계정도, 중간에 거치는 서버도 없습니다.

## 주요 기능

| | |
|---|---|
| **대화** | `agy`가 보관하는 모든 대화를 프로젝트별로 묶고 검색할 수 있습니다. 여기서 시작한 대화를 터미널에서 이어 가거나, 그 반대로 할 수 있습니다. |
| **Swarm** | 실행 중인 Swarm의 개요, 보드, 멤버, 그래프를 실시간으로 갱신해 보여 줍니다. 누가 무엇을 하는지, 누가 막혀 있는지, 누가 도움이 필요한지 한눈에 알 수 있습니다. |
| **사이드 패널** | 변경된 파일 검토, 파일과 아티팩트, 터미널, 사이드 질문을 위한 탭이 있습니다. |
| **파일 미리 보기** | 대화를 떠나지 않고 Markdown, Word, Excel, PowerPoint, PDF, 노트북, HTML, CSV, 이미지, 오디오, 비디오를 볼 수 있습니다. |
| **인용** | 답변, 문서 또는 터미널에서 텍스트를 선택하고 <kbd>⌘</kbd><kbd>L</kbd>을 눌러 인용하거나 <kbd>⌘</kbd><kbd>E</kbd>로 곁에서 질문합니다. |
| **사이드 질문** | `/btw`는 빠른 질문에 전용 탭에서 답합니다. 메인 대화는 이 내용을 보지 못합니다. |
| **모델과 할당량** | 하나의 메뉴에서 모델과 사고 수준을 고릅니다. 사이드바에는 남은 할당량이 표시됩니다. |
| **다른 기기** | 휴대폰이나 두 번째 컴퓨터를 자체 네트워크 또는 Tailscale로 페어링합니다. |

인터페이스는 라이트·다크 테마와 8개 언어로 제공됩니다.

<table>
<tr>
<td><img src="../images/en/overview.webp" alt="개요 카드에 패널, 서브에이전트, 백그라운드 작업, 아티팩트가 나열됩니다"></td>
<td><img src="../images/en/files.webp" alt="파일 탭에 열린 구현 계획"></td>
</tr>
<tr>
<td align="center"><sub>대화의 개요</sub></td>
<td align="center"><sub>파일과 아티팩트</sub></td>
</tr>
<tr>
<td><img src="../images/en/board.webp" alt="다크 테마의 Swarm 메시지 보드"></td>
<td align="center"><img src="../images/en/phone.webp" width="230" alt="휴대폰에서 보는 같은 대화"></td>
</tr>
<tr>
<td align="center"><sub>Swarm의 보드</sub></td>
<td align="center"><sub>휴대폰에서</sub></td>
</tr>
</table>

## 설치

Apple 실리콘 Mac과 로그인이 된 [Antigravity CLI](https://antigravity.google/)가 필요합니다. 확인하려면 터미널에서 `agy`를 한 번 실행하십시오.

1. [최신 릴리스](https://github.com/winbeau/agy-ui/releases/latest)에서 **AgyUI-0.9.2.dmg**를 내려받아 열고, **AgyUI**를 **Applications**로 끌어다 놓습니다.
2. 다음을 한 번 실행합니다. 앱이 Apple의 공증을 받지 않아, 그냥 두면 macOS가 첫 실행을 차단합니다:

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   이 명령을 실행하지 않으려면 AgyUI를 한 번 연 뒤 **시스템 설정 › 개인정보 보호 및 보안 › 그래도 열기**에서 허용하십시오.
3. AgyUI를 엽니다. 프로젝트와 대화가 이미 들어 있습니다.

Intel Mac, Windows, Linux용 빌드는 아직 없습니다. 코드는 이들을 지원하지만, Apple 실리콘의 macOS만 테스트되었습니다.

### 업데이트

AgyUI가 새 버전을 스스로 확인해 오른쪽 위에 표시합니다. 한 번만 클릭하면 됩니다. 작업은 계속되면서 몇 초 안에 새 화면으로 바뀌고, 나머지는 실행 중인 작업이 없을 때나 종료할 때 적용됩니다. 0.9.1 이하에서는 dmg를 한 번 더 내려받아 앱을 교체하세요.

## 데이터

- **입력한 내용이 곧 `agy`가 받는 내용입니다.** AgyUI는 프롬프트, 지침, 도구, MCP 서버를 추가하지 않습니다. AgyUI가 스스로 보내는 유일한 요청은 자동 제목이며, 직접 켜기 전까지는 꺼져 있습니다.
- **로그인은 `agy`에 그대로 남습니다.** AgyUI는 자격 증명을 읽거나 복사하거나 저장하지 않습니다.
- **대화는 `agy`가 보관하는 곳에 그대로 있습니다.** 위치는 `~/.gemini/antigravity-cli`입니다. AgyUI는 이를 읽기 전용으로 엽니다. 대화 삭제는 확인을 거친 뒤 `agy` 자체 명령을 실행합니다.
- **AgyUI 자체 파일**은 `~/.agy-ui`에 있습니다. 설정, 검색 인덱스, 로그입니다. **설정 › 저장 공간**에서 차지하는 공간을 확인할 수 있습니다. `AGY_UI_HOME`으로 위치를 옮길 수 있습니다.
- **Antigravity 데스크톱 앱은 건드리지 않습니다.** 그 대화는 표시되지도, 변경되지도 않습니다.

AgyUI를 제거하려면 앱과 `~/.agy-ui`를 삭제합니다. `agy`의 어떤 것도 영향을 받지 않습니다.

## 단축키

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | 새 대화 |
| <kbd>⌘</kbd><kbd>K</kbd> | 대화와 명령 검색 |
| <kbd>⌘</kbd><kbd>B</kbd> | 사이드바 표시/숨기기 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | 사이드 패널 표시/숨기기 |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | 개요 |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | 선택 항목 인용 / 곁에서 질문 |

모두 **설정 › 키보드**에서 바꿀 수 있습니다. 브라우저에서 새 대화는 <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>입니다.

## 앱 없이 사용하기

같은 인터페이스는 브라우저에서도 동작합니다. 예를 들어 SSH로 접속하는 머신에서 쓸 수 있습니다. 명령줄을 [소스에서 빌드](#소스에서-빌드)한 다음 실행합니다:

```bash
agy-ui serve --open
```

`agy-ui pair`는 다른 기기를 페어링할 코드를 출력합니다. [원격 접근](../remote.md)에서 Tailscale, 자체 HTTPS 프록시, 헤드리스 서버, 휴대폰 알림을 다룹니다.

## 소스에서 빌드

안정 버전 Rust, Node.js 24, pnpm 10이 필요합니다.

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# 데스크톱 앱과 dmg, target/release/bundle에 생성
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# 또는 명령줄만
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

크레이트 이름은 AgyUI의 원본 프로젝트를 따라 여전히 `verre-*`입니다. [CONTRIBUTING.md](../../CONTRIBUTING.md)에 풀 리퀘스트 전에 실행할 검사 목록이 있습니다.

## 더 보기

[원격 접근](../remote.md) · [데스크톱 앱](../desktop.md) · [아키텍처](../ARCHITECTURE.md) · [인터페이스](../UI.md) · [API](../API.md) · [Antigravity 참고](../agents/antigravity.md) · [보안](../../SECURITY.md)

## 크레딧

- EveningStudy의 [Verre](https://github.com/EveningStudy/verre). AgyUI는 이를 포크한 프로젝트이며, Rust 코어는 대부분 원작자의 것입니다.
- [THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md)에 나열된 MIT 라이선스 인터페이스 컴포넌트를 제공한 [T3 Code](https://github.com/pingdotgg/t3code).
- `agy`와 AgyUI가 서로 대화하는 데 쓰는 [Agent Client Protocol](https://agentclientprotocol.com).

AgyUI는 독립 프로젝트입니다. Google이 만들거나 보증하거나 지원하지 않습니다. Antigravity와 Gemini는 Google LLC의 상표입니다.

## 라이선스

[MIT](../../LICENSE)
