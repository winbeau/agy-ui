/** What the published demo opens with: the running swarm, in the Swarm panel. */
const FIRST_VIEW = `t/${encodeURIComponent("antigravity:7c1f0a52-4be8-4d0e-9a63-2f5d18c7b9e4")}?panel=swarm`;

/** Runs in the page before anything else, so it uses only its arguments. */
function boot(base, firstView) {
  const url = new URL(location.href);
  const query = url.searchParams;

  // The landing page names its language once; from then on the demo's own setting counts.
  const language = query.get("lang");
  if (language) {
    try {
      const prefs = JSON.parse(localStorage.getItem("verre:prefs") || "{}");
      localStorage.setItem("verre:prefs", JSON.stringify({ ...prefs, language }));
      query.delete("lang");
    } catch {
      // Without storage the parameter stays in the address and the app reads it there.
    }
  }

  // GitHub Pages answers an address like demo/settings/about with 404.html, which comes back here.
  const route = query.get("route");
  const left = query.size ? `?${query}` : "";
  if (route) history.replaceState(null, "", base + route.replace(/^\/+/, ""));
  else if (url.pathname === base) history.replaceState(null, "", base + firstView + left.replace("?", "&"));
  else history.replaceState(history.state, "", url.pathname + left + url.hash);

  // Embedded in the landing page, the composer would take the focus and scroll that page down to it.
  // The app may move the focus once the visitor has used the demo.
  if (parent !== window) {
    const { focus } = HTMLElement.prototype;
    HTMLElement.prototype.focus = () => {};
    const restore = () => (HTMLElement.prototype.focus = focus);
    for (const used of ["pointerdown", "keydown"]) addEventListener(used, restore, { capture: true, once: true });
  }

  // The panel belongs to the first view only, not to every address after it.
  addEventListener("load", () => {
    const now = new URL(location.href);
    now.searchParams.delete("panel");
    history.replaceState(history.state, "", now);
  });
}

/** Turns the app's page into the demo's: nothing to install, and an address that works in a folder. */
export function demoHtml() {
  let base = "/";
  return {
    name: "agyui:demo-html",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html) => ({
        html: html.replace(/^\s*<(?:link rel="manifest"|meta name="(?:apple-)?mobile-web-app-)[^>]*>\n/gm, ""),
        tags: [{ tag: "script", injectTo: "head-prepend", children: `(${boot})(${JSON.stringify(base)}, ${JSON.stringify(FIRST_VIEW)});` }],
      }),
    },
  };
}
