// Builds everything a macOS release needs in dist/release: the dmg, the signed update of the app,
// the signed interface that running copies can move on to, and the feed that names them.
// Usage: TAURI_SIGNING_PRIVATE_KEY_PATH=<key> node apps/desktop/scripts/release-mac.mjs
//   The public key is read from <key>.pub. TAURI_SIGNING_PRIVATE_KEY_PASSWORD holds the key's
//   password, if it has one.
// To try an update out before it is published: DEBUG_BUILD=1 AGY_UI_UPDATE_FEED=http://127.0.0.1:<port>/latest.json
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = "@tauri-apps/cli@2.12.6";
const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = resolve(desktopDir, "../..");
const outDir = join(repoDir, "dist", "release");
const key = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH;
if (!key || !existsSync(key) || !existsSync(`${key}.pub`)) throw new Error("Set TAURI_SIGNING_PRIVATE_KEY_PATH to the release key; its .pub file has to lie beside it");
const feed = process.env.AGY_UI_UPDATE_FEED;
const debug = Boolean(process.env.DEBUG_BUILD);
const { version } = JSON.parse(readFileSync(join(desktopDir, "src-tauri/tauri.conf.json"), "utf8"));
const base = feed ? dirname(feed) : `https://github.com/winbeau/agy-ui/releases/download/v${version}`;

const env = {
  ...process.env,
  TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, "utf8").trim(),
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? "",
  VERRE_UPDATER_PUBKEY: readFileSync(`${key}.pub`, "utf8").trim(),
};
delete env.TAURI_SIGNING_PRIVATE_KEY_PATH;
const tauri = (...args) => execFileSync("pnpm", ["dlx", CLI, ...args], { cwd: desktopDir, env, stdio: "inherit" });

execFileSync("pnpm", ["--dir", join(repoDir, "apps/web"), "build"], { stdio: "inherit" });
tauri("build", ...(debug ? ["--debug"] : []), "--bundles", debug ? "app" : "app,dmg", "--config", JSON.stringify({ bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey: env.VERRE_UPDATER_PUBKEY } } }));

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const bundle = join(repoDir, "target", debug ? "debug" : "release", "bundle");
const app = "AgyUI-macos-arm64.app.tar.gz";
cpSync(join(bundle, "macos/AgyUI.app.tar.gz"), join(outDir, app));
cpSync(join(bundle, "macos/AgyUI.app.tar.gz.sig"), join(outDir, `${app}.sig`));
if (!debug) cpSync(join(bundle, `dmg/AgyUI_${version}_aarch64.dmg`), join(outDir, `AgyUI-${version}.dmg`));

const web = join(repoDir, "apps/web/dist");
if (JSON.parse(readFileSync(join(web, "interface.json"), "utf8")).version !== version) throw new Error("apps/web/package.json has another version than the app");
const ui = "AgyUI-interface.tar.gz";
execFileSync("tar", ["-czf", join(outDir, ui), "--no-xattrs", "--no-mac-metadata", "-C", web, ...readdirSync(web)], { env: { ...env, COPYFILE_DISABLE: "1" } });
tauri("signer", "sign", join(outDir, ui));

const artifact = (name) => ({ signature: readFileSync(join(outDir, `${name}.sig`), "utf8").trim(), url: `${base}/${name}` });
writeFileSync(join(outDir, "latest.json"), `${JSON.stringify({ version, pub_date: new Date().toISOString(), platforms: { "darwin-aarch64": artifact(app), interface: artifact(ui) } }, null, 2)}\n`);
const sums = readdirSync(outDir).filter((name) => /\.(dmg|gz)$/.test(name)).map((name) => `${createHash("sha256").update(readFileSync(join(outDir, name))).digest("hex")}  ${basename(name)}\n`);
writeFileSync(join(outDir, "SHA256SUMS"), sums.join(""));
console.log(`✓ ${outDir}`);
