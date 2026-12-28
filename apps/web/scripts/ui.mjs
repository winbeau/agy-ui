// Goes through the interface with the demo data in a headless browser, a few pages at a time.
// What the unit tests cannot see is checked here: sizes, positions, colours, focus and history.
// Usage: pnpm e2e [name-filter]     builds the demo first; SKIP_BUILD=1 takes dist-mock as it is,
//                                   INPUT=touch stands for a device without a mouse
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { drivePage, openBrowser, waitFor } from "./chrome.mjs";

const PAGES = 3;
const webDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dist = join(webDir, "dist-mock");
const filter = process.argv[2];
const SWARM = `/t/${encodeURIComponent("antigravity:7c1f0a52-4be8-4d0e-9a63-2f5d18c7b9e4")}`;
const desktop = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };
const phone = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

const checks = [];
/** `run` gets the page's helpers, opened at `path`. */
const check = (name, path, run, view = desktop) => checks.push({ name, path, run, view });

/** Whether two boxes share an edge, give or take the rounding of a zoomed page. */
const same = (a, b, what) => assert(Math.abs(a - b) <= 1, `${what}: ${a} and ${b}`);

check("the composer has no scrollbar of its own", SWARM, async ({ type, evaluate }) => {
  await type(`${"unbroken".repeat(60)} and `.repeat(3));
  const field = await evaluate(`(() => { const e = document.querySelector("textarea[data-composer]"); return { wide: e.scrollWidth - e.clientWidth, x: getComputedStyle(e).overflowX }; })()`);
  assert.equal(field.x, "hidden");
  assert(field.wide <= 1, `${field.wide}px of text stick out`);
});

check("the text, the composer and the scrollbar line up", SWARM, async ({ evaluate, box }) => {
  const outer = await evaluate(`(() => { const r = document.querySelector("textarea[data-composer]").closest(".max-w-\\\\(--chat-content-max-width\\\\)").getBoundingClientRect(); return { left: r.left, right: r.right }; })()`);
  same((await box("[data-quote-root]")).right, (await box(".sheet")).right, "the scrollbar and the edge of the page");
  const card = await box('aside[aria-label="Overview"]');
  assert(outer.right <= card.left, "the overview card covers the composer");
  const row = await box("[data-quote-root] [data-row-id]");
  same((row.left + row.right) / 2, (outer.left + outer.right) / 2, "the middle of the text and of the composer");
  assert(outer.left <= row.left + 1, "the composer is narrower than the text");
});

check("the model's mark has colours and the mode names what applies", SWARM, async ({ evaluate, textOnScreen }) => {
  await textOnScreen("Request review");
  const colours = await evaluate(`(() => {
    const mark = [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Gemini Neon")).querySelector("svg");
    return new Set([...mark.querySelectorAll("[stop-color], [fill]")].map((e) => e.getAttribute("stop-color") ?? e.getAttribute("fill")).filter((c) => c.startsWith("#"))).size;
  })()`);
  assert(colours >= 3, `the mark shows ${colours} colours`);
});

check("the quota ring opens every limit and reads them again", SWARM, async ({ click, evaluate, textOnScreen }) => {
  await click('footer button[aria-label*="left"]');
  await textOnScreen("Weekly limit");
  const popup = `document.querySelector('[data-slot="popover-popup"], [role="dialog"]')`;
  assert.equal(await evaluate(`${popup}.innerText.match(/% left/g).length`), 4);
  assert.match(await evaluate(`getComputedStyle(${popup}.closest(".surface-popover") ?? ${popup}).backgroundColor`), /^rgb\(/, "the page shows through the popover");
  await click('button[aria-label="Refresh"]');
  await textOnScreen("Updated just now");
});

check("the overview lists what is going on first", SWARM, async ({ click, evaluate }) => {
  const section = `document.querySelector('aside section[aria-label="Subagents"]')`;
  await click('aside section[aria-label="Subagents"] button[aria-expanded="false"]');
  const [total, first] = await evaluate(`[Number(${section}.querySelector("button span:nth-child(2)").innerText), ${section}.innerText.split("\\n").length]`);
  assert.match(await evaluate(`${section}.innerText`), /Show \d+ More/);
  await click('aside section[aria-label="Subagents"] button', "Show ");
  await waitFor(() => evaluate(`${section}.innerText.split("\\n").length > ${first}`), "every subagent");
  assert(total > 0);
});

check("a step opens on its content", SWARM, async ({ click, evaluate, textOnScreen }) => {
  await textOnScreen("Posted #42 to board");
  await click('[data-item-id] [role="button"]', "Posted #42 to board");
  await textOnScreen("Last item: a message that has just arrived");
  assert(!await evaluate(`document.querySelector("[data-quote-root]").innerText.includes('"since"')`), "raw data in the conversation");
  const waiting = `[...document.querySelectorAll("[data-item-id]")].find((e) => e.innerText.trim() === "Waiting for board messages after #44")`;
  assert(!await evaluate(`Boolean(${waiting}.querySelector("[aria-expanded]"))`), "a step without content opens");
});

check("a compaction is a divider that opens on its summary", SWARM, async ({ click, evaluate, textOnScreen }) => {
  const divider = `document.querySelector('[data-compaction="completed"]')`;
  await waitFor(() => evaluate(`Boolean(${divider})`), "the divider");
  assert.equal(await evaluate(`${divider}.innerText.trim()`), "Context compacted");
  await click('[data-compaction="completed"] button');
  await textOnScreen("Where things stand");
  assert(!await evaluate(`Boolean(document.querySelector("[data-compacting]"))`), "the ring blinks although nothing is compacted");
});

check("a compaction under way shows in the side panel, and the ring there blinks", `${SWARM}?panel=swarm`, async ({ click, evaluate, textOnScreen }) => {
  await textOnScreen("Compacting context");
  await click("[data-right-drawer] button", "@board-view");
  const ring = (root) => `[...document.querySelectorAll('[role="img"][aria-label*="Context: "]')].find((e) => ${root}e.closest("[data-right-drawer]"))`;
  await waitFor(() => evaluate(`Boolean(${ring("")})`), "the ring in the side panel");
  await textOnScreen("Compacting context");
  const animation = (root) => evaluate(`getComputedStyle(${ring(root)}.querySelector("svg")).animationName`);
  assert.equal(await animation(""), "blink");
  assert.equal(await animation("!"), "none");
});

check("a board post opens and folds with a click", `${SWARM}?panel=swarm`, async ({ click, evaluate }) => {
  await click('[role="tab"]', "Board");
  await waitFor(() => evaluate(`(() => {
    const fold = [...document.querySelectorAll("[data-seq] button[aria-expanded=false]")].at(-1);
    fold?.closest("[data-seq]").scrollIntoView({ block: "center" });
    return Boolean(fold?.previousElementSibling.setAttribute("data-post", "") ?? fold);
  })()`), "a long post");
  const height = () => evaluate(`document.querySelector("[data-post]").getBoundingClientRect().height`);
  const folded = await height();
  await click("[data-post] p");
  await waitFor(async () => await height() > folded, "the open post");
  await delay(600);
  await click("[data-post] p");
  await waitFor(async () => await height() === folded, "the folded post");
});

for (const view of ["Hive", "Mentions"]) {
  check(`the names in the graph are clear of each other and inside: ${view}`, `${SWARM}?panel=swarm`, async ({ click, evaluate }) => {
    await click('[role="tab"]', "Graph");
    await click("button, [role=radio]", view);
    const map = await waitFor(() => evaluate(`(() => {
      const svg = document.querySelector("[data-right-drawer] svg[role=group]");
      const labels = svg ? [...svg.querySelectorAll("g[role=button] text")] : [];
      if (labels.length < 3) return null;
      const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      return { frame: box(svg), names: labels.map(box), cut: labels.filter((e) => e.textContent.endsWith("…")).length };
    })()`), "the map");
    assert.equal(map.cut, 0, "a name is shortened");
    const [left, top, right, bottom] = map.frame;
    map.names.forEach(([l, t, r, b], index) => {
      assert(l >= left - 1 && r <= right + 1 && t >= top - 1 && b <= bottom + 1, "a name is cut off");
      for (const [l2, t2, r2, b2] of map.names.slice(index + 1)) assert(l >= r2 || r <= l2 || t >= b2 || b <= t2, "two names overlap");
    });
  });
}

check("settings open over the page and give it back", SWARM, async ({ click, evaluate, press, box }) => {
  await evaluate(`void (window.kept = document.querySelector("[data-quote-root]"))`);
  await click("footer button", "Settings");
  const dialog = await box('[role="dialog"]');
  same(dialog.left + dialog.right, desktop.width, "centred");
  assert(await evaluate(`location.pathname.startsWith("/settings") && window.kept.isConnected`));
  await click('[role="dialog"] button', "Appearance");
  await press("Escape", 27);
  await waitFor(() => evaluate(`!document.querySelector('[role="dialog"]') && location.pathname.startsWith("/t/")`), "closed settings");
  await evaluate("history.forward()");
  await waitFor(() => evaluate(`Boolean(document.querySelector('[role="dialog"]'))`), "settings after Forward");
  await evaluate("history.back()");
  await waitFor(() => evaluate(`!document.querySelector('[role="dialog"]') && window.kept.isConnected`), "the page after Back");
});

check("a link into settings opens the dialog", "/settings/appearance", async ({ textOnScreen, press, evaluate }) => {
  await textOnScreen("Paper texture");
  await press("Escape", 27);
  await waitFor(() => evaluate(`!document.querySelector('[role="dialog"]') && !location.pathname.startsWith("/settings")`), "closed settings");
});

check("a conversation open in a terminal holds the message back", `${SWARM}?elsewhere=1`, async ({ type, press, evaluate, textOnScreen, click }) => {
  await type("One more thing");
  await click('button[aria-label="Send"]');
  await textOnScreen("This conversation is still loaded in another agy");
  assert.equal(await evaluate(`document.querySelector("textarea[data-composer]").value`), "One more thing");
  await click('[role="alert"] button', "Send anyway");
  await waitFor(() => evaluate(`!document.querySelector('[role="alert"]') && document.querySelector("textarea[data-composer]").value === ""`), "the sent message");
});

check("the sidebar keeps to one pair of edges", SWARM, async ({ evaluate }) => {
  const { rows, head } = await evaluate(`(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; };
    const list = document.querySelector("[data-sidebar-scroller]");
    const title = [...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("New Conversation"));
    return { rows: [...list.querySelectorAll('[data-row^="s:"] > button, [data-row^="project:"] button[class*="group/sidebar-row"], [data-row^="quick:"] button[class*="group/sidebar-row"]')].map(box), head: [box(title)[0], box(document.querySelector('button[aria-label="Search"]'))[1]] };
  })()`);
  assert(rows.length > 4);
  for (const [left, right] of rows) { same(left, head[0], "left edge"); same(right, head[1], "right edge"); }
});

check("the sidebar shows what runs in grey, what is unread in a glowing blue, and no scrollbar", SWARM, async ({ evaluate }) => {
  const dot = (label) => evaluate(`(() => {
    const e = document.querySelector('[data-sidebar-scroller] [role="img"][aria-label="${label}"]');
    if (!e) return null;
    const style = getComputedStyle(e);
    const canvas = document.createElement("canvas").getContext("2d");
    canvas.fillStyle = style.backgroundColor;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
    return { spread: Math.max(r, g, b) - Math.min(r, g, b), glows: style.boxShadow !== "none" };
  })()`);
  const running = await dot("Working");
  assert(running && running.spread < 24 && !running.glows, JSON.stringify(running));
  const unread = await dot("Unread");
  if (unread) assert(unread.spread > 60 && unread.glows, JSON.stringify(unread));
  same(await evaluate(`(() => { const e = document.querySelector("[data-sidebar-scroller]"); return e.offsetWidth - e.clientWidth; })()`), 0, "room for a scrollbar");
});

check("a side chat can be opened again and deleted", SWARM, async ({ type, press, evaluate, textOnScreen, click }) => {
  const rows = () => evaluate(`document.querySelectorAll('aside section[aria-label="Side Questions"] [data-entry]').length`);
  const before = await rows();
  await type("/btw How long is left?");
  await click('button[aria-label="Send"]');
  await waitFor(() => evaluate(`document.querySelector('[data-right-drawer="side"]')?.innerText.includes("the main conversation never sees")`), "the answer");
  await click('[data-right-drawer] button[aria-label="Toggle side panel"]');
  await waitFor(async () => await rows() === before + 1, "the chat in the overview");
  await click('aside section[aria-label="Side Questions"] [data-entry]', "How long is left?");
  await waitFor(() => evaluate(`document.querySelector('[data-right-drawer="side"]')?.innerText.includes("the main conversation never sees")`), "the same chat again");
  await click('[data-right-drawer] button[aria-label="Toggle side panel"]');
  await click('button[aria-label="Delete side question: How long is left?"]');
  await waitFor(async () => await rows() === before, "the deleted chat");
  await textOnScreen("Which member owns the translations?");
});

check("an update moves the page on and keeps it open where it was", `${SWARM}?panel=swarm&update=1`, async ({ click, evaluate, textOnScreen, type }) => {
  await click('[role="tab"]', "Board");
  await type("Not sent yet");
  await evaluate("void (window.before = true)");
  const button = await waitFor(() => evaluate(`(() => { const r = document.querySelector('button[aria-label="Update: 9.9.9"]')?.getBoundingClientRect(); return r ? { left: r.left, top: r.top, count: document.querySelectorAll('button[aria-label^="Update: "]').length } : null; })()`), "the offered update");
  assert(button.top < 40 && button.left > desktop.width * 0.8 && button.count === 1, JSON.stringify(button));
  await click('button[aria-label="Update: 9.9.9"]');
  await waitFor(() => evaluate("window.before === undefined && Boolean(document.querySelector('textarea[data-composer]'))"), "the new page");
  assert.equal(await evaluate(`document.querySelector("textarea[data-composer]").value`), "Not sent yet");
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-right-drawer="swarm"]'))`), "the side panel");
  await click('button[aria-label="Restart"]');
  await textOnScreen("Stop running work and restart?");
  await click('[role="dialog"] button', "Later");
  await click('button[aria-label="Restart"]');
  await click('[role="dialog"] button', "Stop and restart");
  await textOnScreen("Restarting");
});

check("a terminal tab is named once", `${SWARM}?panel=home`, async ({ click, evaluate }) => {
  await click("[data-right-drawer] button", "Terminal");
  await waitFor(() => evaluate(`Boolean(document.querySelector("[data-right-drawer] .xterm"))`), "the terminal");
  const names = await evaluate(`document.querySelector("[data-right-drawer]").innerText.split("\\n").filter((line) => line.trim() === "zsh").length`);
  assert(names <= 1, `the shell is named ${names} times`);
});

const places = ["/new", SWARM, `${SWARM}?panel=swarm`, `${SWARM}?panel=files`, `${SWARM}?panel=changes`, `${SWARM}?panel=side`, "/settings/general", "/settings/agents", "/settings/storage"];
for (const [lang, theme, view] of [["en", "light", desktop], ["de", "dark", { ...desktop, width: 1024 }], ["fr", "light", { ...phone, width: 320 }], ["zh", "dark", phone]]) {
  check(`nothing sticks out or stands still at ${view.width}px, ${lang}, ${theme}`, `/new?lang=${lang}&theme=${theme}`, async ({ open, evaluate, errors }) => {
    for (const place of places) {
      await open(`${place}${place.includes("?") ? "&" : "?"}lang=${lang}&theme=${theme}`);
      await delay(250);
      const page = await evaluate(`({ wide: document.documentElement.scrollWidth - innerWidth, blinking: document.getAnimations().filter((a) => /blink/.test(a.animationName ?? "")).length, empty: !document.body.innerText.trim() })`);
      assert.deepEqual({ place, ...page }, { place, wide: Math.min(page.wide, 0), blinking: 0, empty: false });
      assert.deepEqual(errors(), [], place);
    }
  }, view);
}

if (!process.env.SKIP_BUILD) {
  execFileSync(process.execPath, [join(webDir, "node_modules/vite/bin/vite.js"), "build", "--mode", "mock", "--outDir", "dist-mock", "--logLevel", "warn"], { cwd: webDir, stdio: "inherit" });
}
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".mjs": "text/javascript" };
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
  let file = normalize(join(dist, path));
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  createReadStream(file).pipe(response);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), "agy-ui-e2e-"));
// A machine without a mouse, like a CI runner, would otherwise get the interface for touch screens.
const input = process.env.INPUT === "touch" ? { hover: 1, pointer: 2 } : { hover: 2, pointer: 4 };
const flags = [`--blink-settings=primaryHoverType=${input.hover},availableHoverTypes=${input.hover},primaryPointerType=${input.pointer},availablePointerTypes=${input.pointer}`];
const browser = await openBrowser({ profile, flags });
const failed = [];

async function run({ name, path, run: steps, view }) {
  const { browserContextId } = await browser.send("Target.createBrowserContext");
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId, newWindow: true });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  let errors = [];
  const listen = ({ data }) => {
    const frame = JSON.parse(data);
    if (frame.sessionId !== sessionId) return;
    if (frame.method === "Runtime.exceptionThrown") errors.push(frame.params.exceptionDetails.exception?.description ?? frame.params.exceptionDetails.text);
    if (frame.method === "Runtime.consoleAPICalled" && frame.params.type === "error") errors.push(frame.params.args.map((arg) => arg.value ?? arg.description).join(" "));
  };
  browser.socket.addEventListener("message", listen);
  try {
    for (const domain of ["Page", "Runtime"]) await send(`${domain}.enable`);
    await send("Emulation.setDeviceMetricsOverride", view);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const page = drivePage(send);
    const open = async (at) => {
      const url = new URL(at, origin);
      if (!url.searchParams.has("lang")) url.searchParams.set("lang", "en");
      errors = [];
      await send("Page.navigate", { url: url.href });
      await waitFor(() => page.evaluate(`location.href.startsWith(${JSON.stringify(origin)}) && document.readyState === "complete" && Boolean(document.querySelector("textarea, [role=dialog]"))`), at);
    };
    const type = async (text) => {
      await page.click("textarea[data-composer]");
      await send("Input.insertText", { text });
    };
    const box = (selector) => waitFor(() => page.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null; })()`), selector);
    await open(path);
    await steps({ ...page, open, type, box, errors: () => errors });
    assert.deepEqual(errors, [], "errors on the page");
    console.log(`✓ ${name}`);
  } catch (error) {
    failed.push(name);
    console.log(`✗ ${name}\n  ${String(error.message).replaceAll("\n", "\n  ")}`);
  } finally {
    browser.socket.removeEventListener("message", listen);
    await browser.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  }
}

const queue = checks.filter(({ name }) => !filter || name.includes(filter));
try {
  await Promise.all(Array.from({ length: PAGES }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await run(next);
  }));
} finally {
  await browser.close();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
if (failed.length > 0) {
  console.log(`${failed.length} failed`);
  process.exitCode = 1;
}
