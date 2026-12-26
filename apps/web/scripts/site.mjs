// Assembles the public site (the landing page in site/ and the demo) in dist/site, exactly as it is published.
// Usage: pnpm site            build it
//        pnpm site --serve    build it and serve it the way GitHub Pages does
import { execFileSync } from "node:child_process";
import { cpSync, createReadStream, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Where the site is served: https://winbeau.github.io/agy-ui/ */
const BASE = process.env.SITE_BASE ?? "/agy-ui/";
const webDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const repoDir = resolve(webDir, "../..");
const outDir = join(repoDir, "dist", "site");
const demoDir = join(outDir, "demo");

rmSync(outDir, { recursive: true, force: true });
cpSync(join(repoDir, "site"), outDir, { recursive: true, filter: (path) => !path.endsWith(".DS_Store") });
execFileSync(
  process.execPath,
  [join(webDir, "node_modules/vite/bin/vite.js"), "build", "--mode", "demo", "--base", `${BASE}demo/`, "--outDir", demoDir, "--emptyOutDir", "--logLevel", "warn"],
  { cwd: webDir, stdio: "inherit" },
);
// The demo is a page to look at, not an app to install.
for (const file of ["sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) rmSync(join(demoDir, file));

const notFound = join(outDir, "404.html");
writeFileSync(notFound, readFileSync(notFound, "utf8").replaceAll("%BASE%", BASE));
cpSync(join(webDir, "public/favicon.svg"), join(outDir, "icon.svg"));
const font = join(webDir, "node_modules/@fontsource-variable/google-sans-flex");
cpSync(join(font, "files/google-sans-flex-latin-wght-normal.woff2"), join(outDir, "fonts/google-sans-flex.woff2"));
cpSync(join(font, "LICENSE"), join(outDir, "fonts/LICENSE.txt"));
for (const language of ["en", "zh"])
  for (const picture of ["hero", "phone"]) cpSync(join(repoDir, `docs/images/${language}/${picture}.webp`), join(outDir, `images/${language}/${picture}.webp`));
console.log(`✓ ${outDir}`);

if (process.argv.includes("--serve")) serve(Number(process.env.PORT ?? 5750));

/** GitHub Pages: folders answer with index.html, `page` with page.html, anything else with 404.html. */
function serve(port) {
  const types = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
  };
  const isFile = (path) => existsSync(path) && statSync(path).isFile();
  createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = decodeURIComponent(url.pathname);
    const file = normalize(join(outDir, path.slice(BASE.length)));
    const inside = path.startsWith(BASE) && (file + sep).startsWith(outDir + sep);
    if (`${path}/` === BASE || (inside && !path.endsWith("/") && existsSync(file) && !isFile(file))) {
      res.writeHead(301, { location: `${url.pathname}/${url.search}` }).end();
      return;
    }
    const found = inside ? [file, join(file, "index.html"), `${file}.html`].find(isFile) : undefined;
    res.writeHead(found ? 200 : 404, { "content-type": types[extname(found ?? notFound)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(found ?? notFound).pipe(res);
  }).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}${BASE}`));
}
