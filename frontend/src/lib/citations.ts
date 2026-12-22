const CITE_PREFIX = "#cite-";

/** Turns [1] and [1, 2] into Markdown links, leaving numbers with no source alone. */
export const linkCitations = (answer: string, numbers: number[]) =>
  answer.replace(/\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g, (whole, list: string) => {
    const cited = list.split(",").map(Number);
    if (!cited.every((n) => numbers.includes(n))) return whole;
    return cited.map((n) => `[${n}](${CITE_PREFIX}${n})`).join("");
  });

/** The source number behind a link made by linkCitations, or null for a normal link. */
export const citationNumber = (href?: string) =>
  href?.startsWith(CITE_PREFIX) ? Number(href.slice(CITE_PREFIX.length)) : null;

const words = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/**
 * The sentence of a passage that best matches what the answer says where it
 * cites that passage, or the whole passage when no sentence clearly matches.
 */
export const citedSentence = (
  answer: string,
  number: number,
  passage: string,
) => {
  const cites = new RegExp(`\\[(?:\\d+\\s*,\\s*)*${number}(?:\\s*,\\s*\\d+)*\\]`);
  const claims = answer
    .split(/(?<=[.!?]["”)]?(?:\s*\[[\d,\s]+\])*)\s+(?!\[)|\n+/)
    .filter((sentence) => cites.test(sentence));
  const claimed = words(claims.join(" ").replace(/\[[\d,\s]+\]/g, " "));

  let best = { shared: 2, sentence: passage };
  for (const sentence of passage.split(/(?<=[.!?;])\s+/)) {
    const shared = [...words(sentence)].filter((w) => claimed.has(w)).length;
    if (shared > best.shared) best = { shared, sentence };
  }
  return best.sentence;
};
