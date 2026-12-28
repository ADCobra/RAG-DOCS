// These run inside the page being checked, so each must work on its own.

/** The page's visible text, and links on it that look like terms. */
export function readPage() {
  const links = [...document.querySelectorAll("a[href^='http'], a[href^='/']")]
    .filter((a) => /\b(terms|conditions|privacy|user agreement|eula)\b/i.test(a.textContent))
    .map((a) => ({ text: a.textContent.trim().slice(0, 80), url: a.href }));
  return {
    text: document.body.innerText,
    links: [...new Map(links.map((link) => [link.url, link])).values()].slice(0, 5),
  };
}

/** Scrolls to a quote and highlights it. Spaces and line breaks don't have to match. */
export function showQuote(quote) {
  const compact = (text) => text.replace(/\s/g, "").toLowerCase();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement.closest("script, style, noscript, template")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  );
  let joined = "";
  const origins = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let i = 0; i < node.data.length; i++) {
      const kept = compact(node.data[i]);
      joined += kept;
      for (let k = 0; k < kept.length; k++) origins.push([node, i]);
    }
  }
  const wanted = compact(quote);
  const start = wanted ? joined.indexOf(wanted) : -1;
  if (start < 0) return false;

  const range = document.createRange();
  range.setStart(...origins[start]);
  const [node, offset] = origins[start + wanted.length - 1];
  range.setEnd(node, offset + 1);
  origins[start][0].parentElement.scrollIntoView({ block: "center" });

  if (!document.getElementById("fineprint-style")) {
    const style = document.createElement("style");
    style.id = "fineprint-style";
    style.textContent = "::highlight(fineprint) { background-color: #ffd54a; color: #000; }";
    document.head.append(style);
  }
  CSS.highlights.set("fineprint", new Highlight(range));
  return true;
}
