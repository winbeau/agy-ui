const root = document.documentElement;
const stage = document.querySelector(".stage");
const wide = matchMedia("(min-width: 1080px)");
let frame = null;

const language = () => (root.lang === "en" ? "en" : "zh");
const demoUrl = () => new URL(`demo/?lang=${language()}`, document.baseURI).href;

/** The demo needs room for a sidebar, a conversation and a panel. Below that, its picture links to it. */
function showDemo() {
  root.classList.toggle("embedded", wide.matches);
  if (wide.matches && !frame) {
    frame = document.createElement("iframe");
    frame.src = demoUrl();
    stage.append(frame);
  } else if (!wide.matches && frame) {
    frame.remove();
    frame = null;
  }
  if (frame) frame.title = language() === "en" ? "AgyUI demo" : "AgyUI 演示";
}

function showLanguage() {
  for (const button of document.querySelectorAll("[data-language]")) button.setAttribute("aria-pressed", String(button.dataset.language === language()));
  for (const link of document.querySelectorAll("[data-demo]")) link.href = demoUrl();
}

for (const button of document.querySelectorAll("[data-language]"))
  button.addEventListener("click", () => {
    if (button.dataset.language === language()) return;
    root.lang = button.dataset.language === "en" ? "en" : "zh-Hans";
    try {
      localStorage.setItem("agyui-site:language", button.dataset.language);
    } catch {
      // The choice then lasts until the page is left.
    }
    showLanguage();
    showDemo();
    // `replace` keeps the reload of the demo out of the browser's history.
    frame?.contentWindow.location.replace(demoUrl());
  });

const copy = document.getElementById("copy");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById("command").textContent);
    copy.classList.add("copied");
    setTimeout(() => copy.classList.remove("copied"), 1600);
  } catch {
    getSelection().selectAllChildren(document.getElementById("command"));
  }
});

wide.addEventListener("change", showDemo);
showLanguage();
showDemo();
