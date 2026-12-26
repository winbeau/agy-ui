// Runs before the page is drawn, so that nothing shows in the wrong language or loads for nothing.
(() => {
  let chosen = new URLSearchParams(location.search).get("lang");
  try {
    chosen ??= localStorage.getItem("agyui-site:language");
  } catch {
    // Without storage the browser's language decides every time.
  }
  const first = (navigator.languages ?? [navigator.language]).find((tag) => /^(en|zh)\b/i.test(tag)) ?? "en";
  document.documentElement.lang = /^zh/i.test(chosen ?? first) ? "zh-Hans" : "en";
  document.documentElement.classList.toggle("embedded", matchMedia("(min-width: 1080px)").matches);
})();
