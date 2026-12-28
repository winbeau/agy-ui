<div align="center">

<img src="../../apps/desktop/icon.png" width="128" alt="AgyUI icon">

# AgyUI

**La interfaz de la app Antigravity, para la línea de comandos `agy` que ya usas.**

[![Release](https://img.shields.io/github/v/release/winbeau/agy-ui?color=3783F9&label=release)](https://github.com/winbeau/agy-ui/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/winbeau/agy-ui/total?color=61C27D)](https://github.com/winbeau/agy-ui/releases)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-000000?logo=apple&logoColor=white)](#instalación)
[![License: MIT](https://img.shields.io/github/license/winbeau/agy-ui?color=985CA7)](../../LICENSE)

**[Descargar para macOS](https://github.com/winbeau/agy-ui/releases/latest)** · **[Pruébalo en el navegador](https://winbeau.github.io/agy-ui/)** · [Úsala desde el móvil](../remote.md) · [Compilar desde el código](#compilar-desde-el-código)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · Español · [Deutsch](README.de.md) · [Français](README.fr.md)

<img src="../images/en/hero.webp" width="920" alt="Una conversación en AgyUI con un swarm en marcha: los miembros en la conversación, y el objetivo, las tareas en curso y los hilos en el panel lateral">

<sub>Todas las imágenes muestran los datos de demostración integrados.</sub>

</div>

AgyUI es una ventana sobre la CLI Antigravity de Google. Arranca el `agy` oficial en tu máquina y muestra sus conversaciones, swarms y archivos en una interfaz inspirada en la app de escritorio de Antigravity. Si `agy` funciona en tu terminal, AgyUI funciona: no hay un segundo inicio de sesión, ni una cuenta, ni un servidor de por medio.

## Qué hace

| | |
|---|---|
| **Conversaciones** | Todas las conversaciones que guarda `agy`, agrupadas por proyecto y con búsqueda. Empieza una aquí y continúala en la terminal, o al revés. |
| **Swarms** | Vista general, Tablero, Miembros y Grafo de un swarm en marcha, actualizados en directo: quién trabaja en qué, quién está atascado y quién te necesita. |
| **Panel lateral** | Pestañas para revisar los archivos cambiados, los archivos y artefactos, una terminal y las preguntas al margen. |
| **Vista previa de archivos** | Markdown, Word, Excel, PowerPoint, PDF, cuadernos, HTML, CSV, imágenes, audio y vídeo, sin salir de la conversación. |
| **Citas** | Selecciona texto en una respuesta, un documento o la terminal y pulsa <kbd>⌘</kbd><kbd>L</kbd> para citarlo, o <kbd>⌘</kbd><kbd>E</kbd> para preguntar sobre ello al margen. |
| **Preguntas al margen** | `/btw` responde a una pregunta rápida en su propia pestaña. La conversación principal nunca la ve. |
| **Modelos y cuota** | Elige el modelo y su nivel de razonamiento en un solo menú. La barra lateral muestra lo que te queda de cuota. |
| **Otros dispositivos** | Empareja un móvil o un segundo ordenador a través de tu propia red o de Tailscale. |

La interfaz está disponible en claro y oscuro y en ocho idiomas.

<table>
<tr>
<td><img src="../images/en/overview.webp" alt="La tarjeta de vista general enumera paneles, subagentes, tareas en segundo plano y artefactos"></td>
<td><img src="../images/en/files.webp" alt="Un plan de implementación abierto en la pestaña Archivos"></td>
</tr>
<tr>
<td align="center"><sub>Vista general de una conversación</sub></td>
<td align="center"><sub>Archivos y artefactos</sub></td>
</tr>
<tr>
<td><img src="../images/en/board.webp" alt="El tablero de mensajes de un swarm en el tema oscuro"></td>
<td align="center"><img src="../images/en/phone.webp" width="230" alt="La misma conversación en un móvil"></td>
</tr>
<tr>
<td align="center"><sub>El tablero de un swarm</sub></td>
<td align="center"><sub>En un móvil</sub></td>
</tr>
</table>

## Instalación

Necesitas un Mac con Apple silicon y la [Antigravity CLI](https://antigravity.google/) con la sesión iniciada. Para comprobarlo, ejecuta `agy` una vez en una terminal.

1. Descarga **AgyUI-0.9.5.dmg** de la [última versión](https://github.com/winbeau/agy-ui/releases/latest), ábrelo y arrastra **AgyUI** a **Aplicaciones**.
2. Ejecuta esto una vez. La app no está notarizada por Apple, así que si no, macOS bloqueará su primer arranque:

   ```bash
   xattr -dr com.apple.quarantine /Applications/AgyUI.app
   ```

   Sin el comando, abre AgyUI una vez y luego permítela en **Ajustes del Sistema › Privacidad y seguridad › Abrir igualmente**.
3. Abre AgyUI. Tus proyectos y conversaciones ya están ahí.

Todavía no hay versiones para Mac con Intel, Windows ni Linux. El código las admite, pero solo se ha probado macOS con Apple silicon.

### Actualización

AgyUI busca nuevas versiones por sí sola y las ofrece en la esquina superior derecha. Basta un clic: la nueva interfaz aparece en segundos mientras tus tareas continúan, y el resto se aplica cuando no queda nada en marcha o al salir. Desde 0.9.1 o anterior, descarga el dmg una vez más y sustituye la app.

## Tus datos

- **Lo que escribes es lo que recibe `agy`.** AgyUI no añade prompts, instrucciones, herramientas ni servidores MCP. La única petición que puede hacer por sí sola es un título automático, y está desactivada hasta que la actives.
- **El inicio de sesión se queda en `agy`.** AgyUI nunca lee, copia ni guarda tus credenciales.
- **Las conversaciones se quedan donde las guarda `agy`,** en `~/.gemini/antigravity-cli`. AgyUI las abre en solo lectura. Para borrar una conversación se ejecuta el comando propio de `agy`, después de una confirmación.
- **Los archivos propios de AgyUI** están en `~/.agy-ui`: ajustes, el índice de búsqueda y registros. **Ajustes › Almacenamiento** muestra cuánto espacio ocupan. `AGY_UI_HOME` los mueve a otro sitio.
- **La app de escritorio de Antigravity no se toca.** Sus conversaciones no se muestran ni se modifican.

Para quitar AgyUI, borra la app y `~/.agy-ui`. Nada de `agy` se ve afectado.

## Atajos

| | |
|---|---|
| <kbd>⌘</kbd><kbd>N</kbd> | Nueva conversación |
| <kbd>⌘</kbd><kbd>K</kbd> | Buscar conversaciones y comandos |
| <kbd>⌘</kbd><kbd>B</kbd> | Mostrar u ocultar la barra lateral |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>B</kbd> | Mostrar u ocultar el panel lateral |
| <kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd> | Vista general |
| <kbd>⌥</kbd><kbd>S</kbd> | Swarm |
| <kbd>⌘</kbd><kbd>L</kbd> / <kbd>⌘</kbd><kbd>E</kbd> | Citar la selección / preguntar sobre ella al margen |

Todos se pueden cambiar en **Ajustes › Teclado**. En un navegador, una nueva conversación es <kbd>⇧</kbd><kbd>⌘</kbd><kbd>O</kbd>.

## Sin la app

La misma interfaz también funciona en un navegador, por ejemplo en una máquina a la que accedes por SSH. Compila la línea de comandos [desde el código](#compilar-desde-el-código) y luego:

```bash
agy-ui serve --open
```

`agy-ui pair` imprime un código para emparejar otro dispositivo. [Acceso remoto](../remote.md) cubre Tailscale, tu propio proxy HTTPS, un servidor sin interfaz gráfica y las notificaciones al móvil.

## Compilar desde el código

Necesitas Rust estable, Node.js 24 y pnpm 10.

```bash
pnpm --dir apps/web install --frozen-lockfile
pnpm --dir apps/web build

# La app de escritorio y su dmg, en target/release/bundle
(cd apps/desktop && pnpm dlx @tauri-apps/cli build)

# O solo la línea de comandos
cargo build --release -p verre-cli --features acp,antigravity-store
./target/release/agy-ui serve --open
```

Los crates todavía se llaman `verre-*`, por el proyecto del que viene AgyUI. [CONTRIBUTING.md](../../CONTRIBUTING.md) enumera las comprobaciones que hay que ejecutar antes de un pull request.

## Más

[Acceso remoto](../remote.md) · [App de escritorio](../desktop.md) · [Arquitectura](../ARCHITECTURE.md) · [Interfaz](../UI.md) · [API](../API.md) · [Notas sobre Antigravity](../agents/antigravity.md) · [Seguridad](../../SECURITY.md)

## Créditos

- [Verre](https://github.com/EveningStudy/verre) de EveningStudy. AgyUI es un fork suyo y el núcleo en Rust es en gran parte obra suya.
- [T3 Code](https://github.com/pingdotgg/t3code), por los componentes de interfaz con licencia MIT que se enumeran en [THIRD_PARTY_NOTICES.md](../../apps/web/THIRD_PARTY_NOTICES.md).
- [Agent Client Protocol](https://agentclientprotocol.com), el protocolo con el que se comunican `agy` y AgyUI.

AgyUI es un proyecto independiente. No está hecho, respaldado ni soportado por Google. Antigravity y Gemini son marcas registradas de Google LLC.

## Licencia

[MIT](../../LICENSE)
