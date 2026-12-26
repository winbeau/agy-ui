# Desktop shell (`apps/desktop`)

A Tauri 2 application named AgyUI (`dev.winbeau.agy-ui`). The shell owns the
window, the tray icon and single-instance behaviour; the AgyUI core serves the
UI over `http://127.0.0.1:<port>` and the window loads that URL. There is no
JavaScript frontend of its own — `frontend/` is only a placeholder page shown
before the core URL is known or when the core fails to start.

## Data folder

AgyUI keeps what it writes in `~/.agy-ui` (`%USERPROFILE%\.agy-ui` on Windows).
The agents keep their own sessions in their own folders (`~/.claude`,
`~/.codex`, ...), which AgyUI never moves.

**Settings → Storage** lists the folders AgyUI uses and the space each takes.
Most of it usually goes to two of them, and both can be moved there:

- **Quick chats**: new quick chats are created in the folder you choose. Quick
  chats started earlier stay in their folder and can still be continued,
  because each agent continues a session in the folder it started in. Their
  folder is listed as **Earlier quick chats**.
- **Voice models**: the installed models move to the folder you choose.

Choose an empty or new folder. The reset button next to **Change…** returns to
the default folder inside `~/.agy-ui`.

### Move the whole data folder (Windows)

The rest of the folder holds settings, the search index and logs. To move it
too, point the `AGY_UI_HOME` environment variable at another folder:

1. Quit AgyUI from its tray icon. Closing the window can leave it running in the tray.
2. Move the `.agy-ui` folder from your user folder to a folder that only AgyUI
   uses, for example `D:\AgyUI-data`. Skip this to start with empty settings and
   history. A folder inside the install location, such as
   `D:\Software\AgyUI\userdata`, also works: updates and the uninstaller only
   remove the files they installed.
3. Set the user environment variable `AGY_UI_HOME` to the full path of that
   folder: run `setx AGY_UI_HOME "D:\AgyUI-data"`, or use **Edit environment
   variables for your account** in Windows search (type the path without quotes).
4. Start AgyUI and check **AgyUI data** in **Settings → Storage**.

The installed app keeps updating itself, showing notifications and starting at
sign-in, and `agy-ui serve` uses the same folder.

Quick chats kept in the data folder can only be continued from their original
folder after such a move. To keep continuing them, leave a link at the old
place instead of setting `AGY_UI_HOME` in step 3:

```bat
mklink /J "%USERPROFILE%\.agy-ui" "D:\AgyUI-data"
```

### macOS and Linux

`AGY_UI_HOME` applies to `agy-ui serve` and to the app when it is started from a
shell, but apps opened from the Dock, Finder or a desktop launcher do not see
shell variables. Move the folder and leave a symbolic link instead:

```sh
mv ~/.agy-ui /Volumes/Data/AgyUI && ln -s /Volumes/Data/AgyUI ~/.agy-ui
```

### Removing the data

On Windows, ticking **Delete the application data** in the uninstaller also
removes the data folder: the `AGY_UI_HOME` folder and `%USERPROFILE%\.agy-ui`. A
folder is removed only when everything in it is something AgyUI creates;
otherwise the uninstaller leaves it and names it in a message. The default
quick chat folder (`scratch`) holds work the agents made for you, so it is
removed only when it is empty; otherwise the uninstaller keeps it and names it
in a message. Links inside removed folders are removed without touching what
they point to. Updates never remove data. Folders chosen in
**Settings → Storage** are left in place; delete them yourself. On macOS and
Linux, delete the data folder yourself after removing the app.

## Run in development

Run `cargo run -p verre-desktop` from the workspace root to start the
embedded core and the desktop window. To point the shell at an existing
development server, set `AGY_UI_DESKTOP_URL`:

```sh
AGY_UI_DESKTOP_URL=http://127.0.0.1:8080 cargo run -p verre-desktop
```

With the embedded core, turn on **Keep running when the window closes** under
**Settings → General → Running in the background**. The setting takes effect immediately and is saved
as `closeToTray` in the AgyUI data directory's `config.json`. **Start at sign-in**
next to it registers a login entry for the current user that launches the binary
with `--autostart` (Windows `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`,
macOS `~/Library/LaunchAgents/AgyUI.plist`, Linux `~/.config/autostart/AgyUI.desktop`;
the entry is named `AgyUI`, which the Windows uninstaller also removes). Such a launch
creates the window hidden, so AgyUI waits in the tray. The switch reads the system's
entry each time, so removing it in Task Manager or System Settings shows up as off.
The tray's **Open AgyUI** action restores the window, and **Quit** stops the core
and exits the application. On macOS, opening AgyUI again from the Dock also
restores its window while the core continues running. The window closes
normally in development URL mode.

With the embedded core, the main window opens where it was last, at the same size and
maximized if it was. When no connected screen can show it any more, it is centered on the
main one. The place is kept in `state.json` (see `apps/desktop/src-tauri/src/placement.rs`).

Useful knobs while developing:

- `CARGO_TARGET_DIR=target/desktop` keeps this heavy dependency tree out of
  the default `target/` dir.
- Second launch of the binary focuses the existing window (single instance).
- `--new-instance`, `AGY_UI_MULTI_INSTANCE=1`, or a different executable name
  allows a separate window. Use a different `AGY_UI_HOME` for each embedded core.
- Links outside the core's origin open in the system browser.

## Build

From `apps/desktop` (the Tauri CLI finds `src-tauri/` automatically):

```sh
pnpm dlx @tauri-apps/cli build
```

or `cargo build --release -p verre-desktop` for just the binary without
bundling. Bundle targets come from the per-platform config files
(`tauri.windows.conf.json`, `tauri.macos.conf.json`, `tauri.linux.conf.json`):
NSIS on Windows, `.app` + `.dmg` on macOS, AppImage + deb on Linux.

### Windows

- MSVC toolchain (`rustup target add x86_64-pc-windows-msvc`) and the WebView2
  runtime (present on Windows 11; the NSIS installer bootstraps it).
- Output: `src-tauri/target/desktop/release/bundle/nsis/AgyUI_*.exe`.

### macOS

- `xcode-select --install` for the toolchain; nothing else is needed.
- Output: `bundle/macos/AgyUI.app` and `bundle/dmg/AgyUI_*.dmg`.

### Linux

Debian/Ubuntu packages needed before building:

```sh
sudo apt update
sudo apt install -y \
  build-essential curl wget file libssl-dev \
  libwebkit2gtk-4.1-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev \
  libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev \
  patchelf
```

`patchelf` is used by the AppImage bundler; `fuse`/`libfuse2` is needed to run
the resulting AppImage on distros without FUSE 3.

The Linux release workflow builds on Ubuntu 24.04 and launches the resulting AppImage before uploading it. To check the native window, Python ACP handshake, default file opener, and listener shutdown, run:

```sh
APPIMAGE_EXTRACT_AND_RUN=1 xvfb-run -a dbus-run-session -- node .github/scripts/smoke-appimage.mjs path/to/AgyUI.AppImage
```

## GitHub release

After pushing a version tag, start the release workflow from `main` with
`gh workflow run release.yml --ref main -f tag=<tag>`. It checks out that tag
for verification and packaging. The platform jobs reuse dependency caches
across releases. The workflow attaches the installers only after verification
and every package job pass, then leaves the release as a draft for publication.
Before publishing, fill in the draft's **What's changed** section: Settings →
About shows it, without the download table, when the update is offered.

### macOS release from this machine

`apps/desktop/scripts/release-mac.mjs` builds everything a macOS release needs
in `dist/release`: the dmg, the signed app update, the signed interface and
`latest.json`. It needs the release key, whose public half is built into the
app. Copies that are already installed accept only updates signed with it, so a
lost key means that everyone has to download the dmg once more.

```bash
TAURI_SIGNING_PRIVATE_KEY_PATH=<key> node apps/desktop/scripts/release-mac.mjs
```

### macOS signature

macOS remembers a permission, such as access to **Documents** or the
microphone, for the signature it was given to. An ad hoc signature is different
in every build, so each update asks again. A signature from one fixed
certificate keeps the permissions, even if the certificate is self-signed.

The workflow uses the first of these it finds in the repository secrets:

1. `APPLE_CERTIFICATE` and `APPLE_SIGNING_IDENTITY`: a Developer ID, which can
   also be notarized so that Gatekeeper opens a downloaded copy.
2. `MACOS_SELF_SIGNED_CERTIFICATE` (a base64-encoded `.p12`) and
   `MACOS_SELF_SIGNED_CERTIFICATE_PASSWORD`: Gatekeeper still blocks the first
   start of a downloaded copy.
3. Neither: an ad hoc signature, with a warning in the workflow run.

Changing from one to another, or replacing the self-signed certificate, makes
macOS ask everyone once more, so make it long-lived and keep a backup:

```sh
openssl req -x509 -newkey rsa:2048 -sha256 -days 10950 -keyout key.pem -out cert.pem \
  -subj "/CN=AgyUI self-signed" -addext "basicConstraints=critical,CA:false" \
  -addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=critical,codeSigning"
openssl pkcs12 -export -inkey key.pem -in cert.pem -out verre.p12 \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
```

## Icons

Two SVG sources preserve platform-native proportions:

- `apps/desktop/icon.svg` keeps the 100 px margin of the macOS icon grid (`icon.png` + `src-tauri/icons/icon.icns`).
- `apps/desktop/icon-square.svg` is full-bleed square for Windows and Linux (`src-tauri/icons/icon.ico`, `icon.png`, `32x32.png`, `64x64.png`, `128x128.png`, `128x128@2x.png`, and Windows `Square*Logo.png` / `StoreLogo.png`).

Regenerate macOS `icon.icns` from `icon.svg` and Windows/Linux PNGs + `icon.ico` from `icon-square.svg` so neither overwrites the other:

```sh
pnpm dlx @resvg/resvg-js-cli --fit-width 1024 icon.svg icon.png
pnpm dlx @tauri-apps/cli icon icon.png -o /tmp/verre-macos-icons
cp /tmp/verre-macos-icons/icon.icns src-tauri/icons/icon.icns

pnpm dlx @resvg/resvg-js-cli --fit-width 1024 icon-square.svg /tmp/verre-icon-square.png
pnpm dlx @tauri-apps/cli icon /tmp/verre-icon-square.png -o /tmp/verre-square-icons
cp /tmp/verre-square-icons/*.png /tmp/verre-square-icons/icon.ico src-tauri/icons/
```
