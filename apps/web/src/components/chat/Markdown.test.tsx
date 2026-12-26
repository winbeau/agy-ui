import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/api/client", () => ({ client: () => ({}), connection: () => ({}), isMock: false }));
vi.mock("./highlight", () => ({ useHighlighter: () => null }));

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const listen = () => undefined;
  Object.assign(globalThis, {
    window: globalThis,
    addEventListener: listen,
    matchMedia: () => ({ matches: false, addEventListener: listen }),
    localStorage: storage,
    sessionStorage: storage,
    location: { search: "?lang=en", pathname: "/", hash: "", protocol: "http:", hostname: "localhost" },
    history: { state: null, replaceState: listen },
    document: {
      addEventListener: listen,
      querySelector: () => null,
      documentElement: { dataset: {}, classList: { toggle: listen }, style: { setProperty: listen, removeProperty: listen } },
    },
  });
});

const { Markdown } = await import("./Markdown");

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

describe("task lists", () => {
  it.each([
    ["tight", "- [x] Read **boards**\n- [ ] Wait"],
    ["loose", "- [x] Read **boards**\n\n- [ ] Wait"],
  ])("shows one checkbox per item and no brackets in a %s list", (_, text) => {
    const out = html(text);
    expect(out.match(/<input/g)).toHaveLength(2);
    expect(out.match(/checked=""/g)).toHaveLength(1);
    expect(out).not.toMatch(/\[[x ]\]/);
    expect(out).toContain("<strong>boards</strong>");
  });
});
