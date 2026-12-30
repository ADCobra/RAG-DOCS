import { readPage, showQuote } from "./page.js";

const DEFAULT_SERVER = "http://localhost:3000";
const SHORTEST = 200; // the same limits as the server
const LONGEST = 400_000;
const RISKS = { high: "High risk", medium: "Medium risk", low: "Low risk" };

const main = document.getElementById("main");
const language = document.getElementById("language");
const server = document.getElementById("server");
const saved = document.getElementById("saved");

/** Text is only ever added as text, never as HTML, because it comes from web pages. */
const element = (tag, properties = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
};

const settings = await chrome.storage.local.get({ server: DEFAULT_SERVER, language: "en" });
server.value = settings.server;
language.value = settings.language;
language.addEventListener("change", () => chrome.storage.local.set({ language: language.value }));

const run = async (func, ...args) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
  return result;
};

const fail = (message, links = []) => {
  main.replaceChildren(element("p", {}, message));
  if (links.length) {
    main.append(element("p", {}, "This page links to:"));
    main.append(
      element(
        "ul",
        {},
        ...links.map(({ text, url }) =>
          element(
            "li",
            {},
            element("button", { className: "link", onclick: () => chrome.tabs.create({ url }) }, text || url),
          ),
        ),
      ),
    );
  }
  main.append(element("button", { onclick: check }, "Try again"));
};

/** A link that scrolls the page to the sentence, or says that it can't. */
const showLink = (quote) =>
  element(
    "button",
    {
      className: "link",
      onclick: async ({ target }) => {
        if (!(await run(showQuote, quote))) target.replaceWith("This sentence could not be shown on the page.");
      },
    },
    "Show it on the page",
  );

/** Where a finding is on the page. A risk that comes from several clauses quotes each of them. */
const places = ({ quote, also = [] }) =>
  also.length
    ? element(
        "ol",
        {},
        ...[quote, ...also.map((place) => place.quote)].map((text) =>
          element("li", {}, element("q", {}, text), showLink(text)),
        ),
      )
    : showLink(quote);

const show = ({ findings, warnings }) => {
  main.replaceChildren();
  if (warnings.length) {
    main.append(
      element("p", { className: "warning" }, `This page gives orders to AI tools: “${warnings[0].quote}”`),
    );
  }
  const risky = findings.filter((f) => f.risk !== "low").length;
  main.append(
    element("p", {}, risky ? `${risky} ${risky === 1 ? "clause" : "clauses"} to think about before you agree.` : "Nothing unusual was found."),
    element(
      "ul",
      {},
      ...findings.map((f) =>
        element(
          "li",
          {},
          element("span", { className: `risk ${f.risk}` }, RISKS[f.risk]),
          element("span", { className: "label" }, f.clause === "linked" ? `${f.also.length + 1} clauses, read together` : f.label),
          element("h2", {}, f.title),
          element("p", {}, f.why),
          places(f),
        ),
      ),
    ),
    element("p", { className: "quiet" }, "Written by AI. Not legal advice."),
  );
};

async function check() {
  let page;
  try {
    page = await run(readPage);
  } catch {
    return fail("Your browser doesn't let extensions read this page.");
  }
  if (page.text.length < SHORTEST) return fail("There is too little text on this page to check.", page.links);
  if (page.text.length > LONGEST) return fail("This page is too long to check.", page.links);

  main.replaceChildren(element("p", {}, "Reading the terms. This can take a minute, so keep this window open."));
  try {
    const { server: address } = await chrome.storage.local.get({ server: DEFAULT_SERVER });
    const response = await fetch(`${address}/api/v1/terms`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: page.text, language: language.value }),
    });
    const data = await response.json();
    if (!response.ok) return fail(data.message ?? "The terms could not be checked.", page.links);
    show(data.result);
  } catch {
    fail("The Fineprint server could not be reached. Check the address below.");
  }
}
document.getElementById("check").addEventListener("click", check);

document.getElementById("settings").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { origin, protocol } = new URL(server.value);
  // Asking for one site at a time means the extension never gets access to all of them.
  const allowed =
    origin === DEFAULT_SERVER ||
    (protocol === "https:" && (await chrome.permissions.request({ origins: [`${origin}/*`] })));
  if (allowed) await chrome.storage.local.set({ server: origin });
  saved.textContent = allowed ? "Saved." : "Not saved. The address must start with https and be allowed.";
});
