// Starts a headless Chromium and drives its pages over the DevTools protocol.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const browserPath = process.env.CHROME_PATH || (process.platform === "win32"
  ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  : process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/google-chrome");

/** The first start on a fresh machine can take well over ten seconds. */
const START_TIMEOUT = 60_000;

export async function waitFor(check, description, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await Promise.resolve().then(check).catch((error) => {
      if (!/^Runtime\.evaluate: (Inspected target navigated or closed|Cannot find default execution context)/.test(error.message)) throw error;
    });
    if (result) return result;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

/** A browser with its own `profile` folder, which the caller removes after `close`. */
export async function openBrowser({ profile, flags = [] }) {
  assert(existsSync(browserPath), "Set CHROME_PATH to a Chromium or Edge executable");
  const browser = spawn(browserPath, [
    "--headless", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", ...flags,
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore" });
  const exited = once(browser, "exit");
  const portFile = join(profile, "DevToolsActivePort");
  let socket;
  const stop = async () => {
    socket?.close();
    const closed = await Promise.race([exited.then(() => true, () => true), delay(5_000, false, { ref: false })]);
    if (closed) return;
    browser.kill();
    await exited.catch(() => {});
  };
  try {
    const [port, devtools] = await waitFor(() => {
      if (!existsSync(portFile)) return null;
      try {
        const parts = readFileSync(portFile, "utf8").trim().split(/\r?\n/);
        return parts.length === 2 ? parts : null;
      } catch (error) {
        if (error.code === "EBUSY" || error.code === "ENOENT" || error.code === "EACCES") return null;
        throw error;
      }
    }, "Chromium", START_TIMEOUT);
    socket = new WebSocket(`ws://127.0.0.1:${port}${devtools}`);
    await once(socket, "open", { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    browser.kill();
    await stop();
    throw error;
  }
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const frame = JSON.parse(data);
    pending.get(frame.id)?.(frame);
  });
  const send = (method, params = {}, target) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeoutError = new Error(`DevTools timed out on ${method}${params.type ? ` (${params.type})` : ""}`);
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(timeoutError);
    }, 8_000);
    pending.set(id, (frame) => {
      clearTimeout(timeout);
      pending.delete(id);
      if (frame.error) reject(new Error(`${method}: ${frame.error.message}`));
      else resolve(frame.result);
    });
    socket.send(JSON.stringify({ id, method, params, ...(target ? { sessionId: target } : {}) }));
  });
  const close = async () => {
    if (socket.readyState === WebSocket.OPEN) await send("Browser.close").catch(() => {});
    await stop();
  };
  return { socket, send, close };
}

/** What a person does on a page, for a `send` that is bound to it. */
export function drivePage(send) {
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const textOnScreen = (text) => waitFor(() => evaluate(`document.body?.innerText.includes(${JSON.stringify(text)})`), text);
  const visiblePoint = (selector, text) => {
    let previous;
    return waitFor(async () => {
      const point = await evaluate(`(() => {
        const element = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) =>
          !node.disabled && node.getAttribute("aria-disabled") !== "true" && node.getClientRects().length &&
          (${JSON.stringify(text ?? null)} === null || node.innerText.trim().startsWith(${JSON.stringify(text ?? "")})));
        if (!element) return null;
        element.scrollIntoView({ block: "nearest", behavior: "instant" });
        const bounds = element.getBoundingClientRect();
        const x = bounds.x + bounds.width / 2;
        const y = bounds.y + bounds.height / 2;
        return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      })()`);
      const stationary = point && point.x === previous?.x && point.y === previous.y;
      previous = point;
      return stationary ? point : null;
    }, text ?? selector);
  };
  const click = async (selector, text) => {
    const point = await visiblePoint(selector, text);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
  };
  const tap = async (selector, text) => {
    const point = await visiblePoint(selector, text);
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const press = async (key, windowsVirtualKeyCode) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode });
  };
  const rightClick = async (selector, text) => {
    const point = await visiblePoint(selector, text);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", clickCount: 1, ...point });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", clickCount: 1, ...point });
  };
  return { evaluate, textOnScreen, visiblePoint, click, tap, press, rightClick };
}
