import { expect, it } from "vitest";
import { decodeBytes, findLinks, pillSpot, quotableOutput, takeInput } from "./text";

const urls = (text: string) => findLinks(text).map(({ url }) => url);

it("finds addresses without the punctuation around them", () => {
  expect(urls("  ➜  Local:   http://localhost:5173/")).toEqual(["http://localhost:5173/"]);
  expect(urls("see https://a.dev/x?y=1#z, or (https://b.dev/c).")).toEqual(["https://a.dev/x?y=1#z", "https://b.dev/c"]);
  expect(urls("https://en.wikipedia.org/wiki/Shell_(computing)")).toEqual(["https://en.wikipedia.org/wiki/Shell_(computing)"]);
  expect(urls("打开 https://a.dev/文档。然后")).toEqual(["https://a.dev/文档"]);
  expect(urls("file:///etc/passwd javascript:alert(1) http://")).toEqual([]);
});

it("reports where an address stands", () => {
  const text = "at https://a.dev/b.";
  const [link] = findLinks(text);
  expect(text.slice(link!.start, link!.end)).toBe("https://a.dev/b");
});

it("splits long input without breaking a character", () => {
  expect(takeInput("ls\r", 8)).toEqual(["ls\r", ""]);
  expect(takeInput("abcdef", 4)).toEqual(["abcd", "ef"]);
  expect(takeInput("abc😀", 4)).toEqual(["abc", "😀"]);
});

it("decodes output as bytes, so a character may span two messages", () => {
  const bytes = new TextEncoder().encode("语");
  const base64 = (part: Uint8Array) => btoa(String.fromCharCode(...part));
  const parts = [decodeBytes(base64(bytes.slice(0, 2))), decodeBytes(base64(bytes.slice(2)))];
  expect(parts.map((part) => part.length)).toEqual([2, 1]);
  expect(new TextDecoder().decode(new Uint8Array(parts.flatMap((part) => [...part])))).toBe("语");
});

it("quotes output without the spaces that fill its rows", () => {
  expect(quotableOutput("\nfirst   \n\n  second\t \n   \n")).toBe("first\n\n  second");
  expect(quotableOutput("one\r\ntwo  \r\n")).toBe("one\ntwo");
  expect(quotableOutput("  \n ")).toBeNull();
});

it("keeps the selection's buttons inside the panel", () => {
  const pill = { width: 200, height: 28 };
  const panel = { width: 500, height: 300 };
  expect(pillSpot({ x: 250, top: 40, bottom: 56 }, pill, panel)).toEqual({ left: 150, top: 62 });
  expect(pillSpot({ x: 5, top: 40, bottom: 56 }, pill, panel).left).toBe(12);
  expect(pillSpot({ x: 495, top: 40, bottom: 56 }, pill, panel).left).toBe(288);
  expect(pillSpot({ x: 250, top: 264, bottom: 280 }, pill, panel).top).toBe(230);
  expect(pillSpot({ x: 250, top: -400, bottom: 300 }, pill, panel).top).toBe(12);
});
