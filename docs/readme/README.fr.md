<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI icon">

# AgyUI

**L'interface de l'application Antigravity, pour la ligne de commande `agy` que vous utilisez déjà.**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#installer)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[Télécharger pour macOS](https://github.com/winbeau/agy-ui/releases/latest)** · **[L’essayer dans le navigateur](https://winbeau.github.io/agy-ui/)** · [L'utiliser depuis un téléphone](../remote.md) · [Compiler depuis les sources](#compiler-depuis-les-sources)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Deutsch](README.de.md) · Français

<img src="../images/en/hero.webp" width="920" alt="Une conversation dans AgyUI avec un swarm au travail : les membres dans la conversation, et l'objectif, les tâches en cours et les fils dans le panneau latéral">

<sub>Toutes les images montrent des données de démonstration intégrées.</sub>

</div>

AgyUI est une fenêtre sur la CLI Antigravity de Google. Elle lance l'outil officiel `agy` sur votre machine et affiche ses conversations, ses swarms et ses fichiers dans une interface inspirée de l'application de bureau Antigravity. Si `agy` fonctionne dans votre terminal, AgyUI fonctionne : pas de seconde connexion, pas de compte et aucun serveur entre les deux.

## Ce qu'il fait

| | |
|---|---|
| **Conversations** | Toutes les conversations conservées par `agy`, regroupées par projet et interrogeables. Commencez-en une ici et poursuivez-la dans le terminal, ou l'inverse. |
| **Swarms** | Vue d'ensemble, Tableau, Membres et Graphe d'un swarm en cours d'exécution, mis à jour en direct : qui travaille sur quoi, qui est bloqué et qui a besoin de vous. |
| **Panneau latéral** | Des onglets pour relire les fichiers modifiés, les fichiers et artefacts, un terminal, et des questions annexes. |
| **Aperçu des fichiers** | Markdown, Word, Excel, PowerPoint, PDF, notebooks, HTML, CSV, images, audio et vidéo, sans quitter la conversation. |
| **Citations** | Sélectionnez du texte dans une réponse, un document ou le terminal et appuyez sur <kbd>⌘</kbd><kbd>L</kbd> pour le citer, ou sur <kbd>⌘</kbd><kbd>E</kbd> pour poser une question à côté. |
| **Questions annexes** | `/btw` répond à une question rapide dans son propre onglet. La conversation principale ne le voit jamais. |
| **Modèles et quota** | Choisissez le modèle et son niveau de réflexion dans un seul menu. La barre latérale indique ce qu'il reste de votre quota. |
| **Autres appareils** | Associez un téléphone ou un second ordinateur via votre propre réseau ou Tailscale. |

L'interface existe en clair et en sombre, et en huit langues.

<table>
<tr>
<td><img src="../images/en/overview.webp" alt="La carte d'aperçu liste les panneaux, les sous-agents, les tâches en arrière-plan et les artefacts"></td>
<td><img src="../images/en/files.webp" alt="Un plan d'implémentation ouvert dans l'onglet Fichiers"></td>
</tr>
<tr>
<td align="center"><sub>Vue d'ensemble d'une conversation</sub></td>
<td align="center"><sub>Fichiers et artefacts</sub></td>
</tr>
<tr>
<td><img src="../images/en/board.webp" alt="Le tableau de messages d'un swarm dans le thème sombre"></td>
<td align="center"><img src="../images/en/phone.webp" width="230" alt="La même conversation sur un téléphone"></td>
</tr>
<tr>
<td align="center"><sub>Le tableau d'un swarm</sub></td>
<td align="center"><sub>Sur un téléphone</sub></td>
</tr>
</table>

## Installer

Il vous faut un Mac à puce Apple et l'[Antigravity CLI](https://antigravity.google/), avec une session ouverte. Pour vérifier, lancez `agy` une fois dans un terminal.

1. Téléchargez **AgyUI-0.9.4.dmg** depuis la [dernière version](https://github.com/winbeau/agy-ui/releases/latest), ouvrez-la et glissez **AgyUI** dans **Applications**.
2. Lancez ceci une fois. L'application n'est pas notariée par Apple, macOS bloque donc son premier lancement sinon :

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   Sans cette commande, ouvrez AgyUI une fois puis autorisez-la dans **Réglages Système › Confidentialité et sécurité › Ouvrir quand même**.
3. Ouvrez AgyUI. Vos projets et conversations sont déjà là.

Il n'existe pas encore de version pour les Mac Intel, Windows ou Linux. Le code les prend en charge, mais seul macOS sur Apple silicon a été testé.

### Mise à jour

AgyUI cherche elle-même les nouvelles versions et les propose en haut à droite. Un clic suffit : la nouvelle interface apparaît en quelques secondes pendant que vos tâches continuent, et le reste prend effet dès que plus rien ne tourne ou quand vous quittez. Depuis la 0.9.1 ou une version antérieure, téléchargez encore une fois le dmg et remplacez l'application.

## Vos données

- **Ce que vous tapez est ce que `agy` reçoit.** AgyUI n'ajoute aucun prompt, aucune instruction, aucun outil ni serveur MCP. La seule requête qu'elle peut faire d'elle-même est un titre automatique, et il est désactivé tant que vous ne l'activez pas.
- **La connexion reste avec `agy`.** AgyUI ne lit, ne copie et ne stocke jamais vos identifiants.
- **Les conversations restent là où `agy` les garde,** dans `~/.gemini/antigravity-cli`. AgyUI les ouvre en lecture seule. Supprimer une conversation exécute la commande propre à `agy`, après une confirmation.
- **Les fichiers propres à AgyUI** sont dans `~/.agy-ui` : réglages, index de recherche et journaux. **Réglages › Stockage** indique l'espace qu'ils occupent. `AGY_UI_HOME` les déplace ailleurs.
- **L'application de bureau Antigravity n'est pas touchée.** Ses conversations ne sont ni affichées ni modifiées.

Pour supprimer AgyUI, effacez l'application et `~/.agy-ui`. Rien de `agy` n'est affecté.

## Raccourcis

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | Nouvelle conversation |
| <kbd>⌘</kbd><kbd>K</kbd> | Rechercher des conversations et des commandes |
| <kbd>⌘</kbd><kbd>B</kbd> | Afficher ou masquer la barre latérale |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | Afficher ou masquer le panneau latéral |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | Vue d'ensemble |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | Citer la sélection / poser une question à côté |

Tous sont modifiables dans **Réglages › Clavier**. Dans un navigateur, une nouvelle conversation est <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>.

## Sans l'application

La même interface fonctionne aussi dans un navigateur, par exemple sur une machine à laquelle vous accédez en SSH. Compilez la ligne de commande [depuis les sources](#compiler-depuis-les-sources), puis :

```bash
agy-ui serve --open
```

`agy-ui pair` affiche un code pour associer un autre appareil. [Accès distant](../remote.md) traite de Tailscale, de votre propre proxy HTTPS, d'un serveur sans écran et des notifications sur téléphone.

## Compiler depuis les sources

Il vous faut Rust stable, Node.js 24 et pnpm 10.

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# L'application de bureau et son dmg, dans target/release/bundle
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# Ou seulement la ligne de commande
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

Les crates s'appellent toujours `verre-*`, du nom du projet dont AgyUI est issu. [CONTRIBUTING.md](../../CONTRIBUTING.md) liste les vérifications à lancer avant une pull request.

## Pour aller plus loin

[Accès distant](../remote.md) · [Application de bureau](../desktop.md) · [Architecture](../ARCHITECTURE.md) · [Interface](../UI.md) · [API](../API.md) · [Notes sur Antigravity](../agents/antigravity.md) · [Sécurité](../../SECURITY.md)

## Crédits

- [Verre](https://github.com/EveningStudy/verre) par EveningStudy. AgyUI en est un fork, et le cœur Rust est en grande partie le leur.
- [T3 Code](https://github.com/pingdotgg/t3code), pour les composants d'interface sous licence MIT listés dans [THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md).
- [Agent Client Protocol](https://agentclientprotocol.com), que `agy` et AgyUI utilisent pour dialoguer.

AgyUI est un projet indépendant. Il n'est ni réalisé, ni approuvé, ni soutenu par Google. Antigravity et Gemini sont des marques de Google LLC.

## Licence

[MIT](../../LICENSE)
