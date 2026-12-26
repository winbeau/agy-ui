<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI-Symbol">

# AgyUI

**Die Oberfläche der Antigravity-App für die `agy`-Kommandozeile, die du schon nutzt.**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#installation)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[Für macOS herunterladen](https://github.com/winbeau/agy-ui/releases/latest)** · **[Im Browser ausprobieren](https://winbeau.github.io/agy-ui/)** · [Vom Handy aus nutzen](../remote.md) · [Aus dem Quellcode bauen](#aus-dem-quellcode-bauen)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · Deutsch · [Français](README.fr.md)

<img src="../images/en/hero.webp" width="920" alt="Eine Unterhaltung in AgyUI mit einem arbeitenden Swarm: die Mitglieder in der Unterhaltung sowie Ziel, laufende Aufgaben und Threads im Seitenbereich">

<sub>Alle Bilder zeigen die eingebauten Demodaten.</sub>

</div>

AgyUI ist ein Fenster über Googles Antigravity-CLI. Es startet das offizielle `agy` auf deinem Rechner und zeigt dessen Unterhaltungen, Swarms und Dateien in einer Oberfläche, die der Antigravity-Desktop-App nachempfunden ist. Wenn `agy` in deinem Terminal funktioniert, funktioniert AgyUI: kein zweiter Login, kein Konto und kein Server dazwischen.

## Was es kann

| | |
|---|---|
| **Unterhaltungen** | Jede Unterhaltung, die `agy` speichert, nach Projekt gruppiert und durchsuchbar. Starte eine hier und setze sie im Terminal fort – oder umgekehrt. |
| **Swarms** | Übersicht, Board, Mitglieder und Graph eines laufenden Swarms, live aktualisiert: wer woran arbeitet, wer feststeckt und wer dich braucht. |
| **Seitenbereich** | Tabs für die Durchsicht geänderter Dateien, für Dateien und Artefakte, ein Terminal und Seitenfragen. |
| **Dateivorschau** | Markdown, Word, Excel, PowerPoint, PDF, Notebooks, HTML, CSV, Bilder, Audio und Video – ohne die Unterhaltung zu verlassen. |
| **Zitate** | Wähle Text in einer Antwort, einem Dokument oder im Terminal aus und drücke <kbd>⌘</kbd><kbd>L</kbd>, um ihn zu zitieren, oder <kbd>⌘</kbd><kbd>E</kbd>, um nebenbei danach zu fragen. |
| **Seitenfragen** | `/btw` beantwortet eine kurze Frage in einem eigenen Tab. Die Hauptunterhaltung bekommt davon nichts mit. |
| **Modelle und Kontingent** | Wähle Modell und Denkstufe in einem Menü. Die Seitenleiste zeigt, wie viel von deinem Kontingent übrig ist. |
| **Andere Geräte** | Koppele ein Handy oder einen zweiten Computer über dein eigenes Netzwerk oder Tailscale. |

Die Oberfläche gibt es hell und dunkel und in acht Sprachen.

<table>
<tr>
<td><img src="../images/en/overview.webp" alt="Die Übersichtskarte listet Panels, Subagenten, Hintergrundaufgaben und Artefakte"></td>
<td><img src="../images/en/files.webp" alt="Ein Implementierungsplan, geöffnet im Dateien-Tab"></td>
</tr>
<tr>
<td align="center"><sub>Übersicht einer Unterhaltung</sub></td>
<td align="center"><sub>Dateien und Artefakte</sub></td>
</tr>
<tr>
<td><img src="../images/en/board.webp" alt="Das Message Board eines Swarms im dunklen Design"></td>
<td align="center"><img src="../images/en/phone.webp" width="230" alt="Dieselbe Unterhaltung auf einem Handy"></td>
</tr>
<tr>
<td align="center"><sub>Das Board eines Swarms</sub></td>
<td align="center"><sub>Auf einem Handy</sub></td>
</tr>
</table>

## Installation

Du brauchst einen Mac mit Apple Silicon und die [Antigravity CLI](https://antigravity.google/), angemeldet. Zum Prüfen starte `agy` einmal in einem Terminal.

1. Lade **AgyUI-0.9.4.dmg** von der [neuesten Version](https://github.com/winbeau/agy-ui/releases/latest) herunter, öffne sie und zieh **AgyUI** in **Programme**.
2. Führe das einmal aus. Die App ist nicht von Apple beglaubigt, deshalb blockiert macOS sonst den ersten Start:

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   Ohne den Befehl öffne AgyUI einmal und erlaube es dann unter **Systemeinstellungen › Datenschutz & Sicherheit › Dennoch öffnen**.
3. Öffne AgyUI. Deine Projekte und Unterhaltungen sind schon da.

Für Intel-Macs, Windows und Linux gibt es noch keine Builds. Der Code unterstützt sie, aber getestet ist nur macOS auf Apple Silicon.

### Aktualisieren

AgyUI sucht selbst nach einer neuen Version und bietet sie oben rechts an. Ein Klick genügt: Die neue Oberfläche erscheint in wenigen Sekunden, während deine Aufgaben weiterlaufen; der Rest wird übernommen, sobald nichts mehr läuft oder wenn du AgyUI beendest. Von 0.9.1 oder älter aus lade noch einmal das dmg herunter und ersetze die App.

## Deine Daten

- **Was du tippst, bekommt `agy`.** AgyUI fügt keine Prompts, Anweisungen, Tools oder MCP-Server hinzu. Die einzige Anfrage, die es von sich aus stellt, ist ein automatischer Titel – und der ist aus, bis du ihn einschaltest.
- **Die Anmeldung bleibt bei `agy`.** AgyUI liest, kopiert oder speichert deine Zugangsdaten nie.
- **Unterhaltungen bleiben dort, wo `agy` sie ablegt,** in `~/.gemini/antigravity-cli`. AgyUI öffnet sie schreibgeschützt. Eine Unterhaltung löschen ruft den eigenen Befehl von `agy` auf, nach einer Bestätigung.
- **AgyUIs eigene Dateien** liegen in `~/.agy-ui`: Einstellungen, der Suchindex und Logs. **Einstellungen › Speicher** zeigt, wie viel Platz sie brauchen. `AGY_UI_HOME` verschiebt sie woanders hin.
- **Die Antigravity-Desktop-App bleibt unangetastet.** Ihre Unterhaltungen werden nicht angezeigt und nicht verändert.

Um AgyUI zu entfernen, lösche die App und `~/.agy-ui`. Von `agy` wird nichts angetastet.

## Tastenkürzel

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | Neue Unterhaltung |
| <kbd>⌘</kbd><kbd>K</kbd> | Unterhaltungen und Befehle durchsuchen |
| <kbd>⌘</kbd><kbd>B</kbd> | Seitenleiste ein- oder ausblenden |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | Seitenbereich ein- oder ausblenden |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | Übersicht |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | Auswahl zitieren / nebenbei danach fragen |

Alle lassen sich unter **Einstellungen › Tastatur** ändern. Im Browser startest du eine neue Unterhaltung mit <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>.

## Ohne App

Dieselbe Oberfläche läuft auch im Browser, zum Beispiel auf einem Rechner, den du per SSH erreichst. Baue die Kommandozeile [aus dem Quellcode](#aus-dem-quellcode-bauen) und starte dann:

```bash
agy-ui serve --open
```

`agy-ui pair` gibt einen Code aus, um ein weiteres Gerät zu koppeln. [Remotezugriff](../remote.md) behandelt Tailscale, deinen eigenen HTTPS-Proxy, einen Headless-Server und Benachrichtigungen aufs Handy.

## Aus dem Quellcode bauen

Du brauchst stabiles Rust, Node.js 24 und pnpm 10.

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# Die Desktop-App und ihr dmg, in target/release/bundle
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# Oder nur die Kommandozeile
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

Die Crates heißen noch `verre-*`, nach dem Projekt, aus dem AgyUI stammt. [CONTRIBUTING.md](../../CONTRIBUTING.md) listet die Prüfungen auf, die du vor einem Pull Request laufen lassen solltest.

## Mehr

[Remotezugriff](../remote.md) · [Desktop-App](../desktop.md) · [Architektur](../ARCHITECTURE.md) · [Oberfläche](../UI.md) · [API](../API.md) · [Antigravity-Notizen](../agents/antigravity.md) · [Sicherheit](../../SECURITY.md)

## Danksagungen

- [Verre](https://github.com/EveningStudy/verre) von EveningStudy. AgyUI ist ein Fork davon, und der Rust-Kern stammt größtenteils von dort.
- [T3 Code](https://github.com/pingdotgg/t3code), für MIT-lizenzierte Oberflächenkomponenten, aufgeführt in [THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md).
- [Agent Client Protocol](https://agentclientprotocol.com), das `agy` und AgyUI miteinander sprechen.

AgyUI ist ein unabhängiges Projekt. Es wird nicht von Google hergestellt, unterstützt oder empfohlen. Antigravity und Gemini sind Marken von Google LLC.

## Lizenz

[MIT](../../LICENSE)
