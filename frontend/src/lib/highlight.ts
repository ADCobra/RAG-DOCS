export interface Mark {
  quote: string;
  className: string;
}

const LOOKALIKES: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u2013": "-",
  "\u2014": "-",
};

/** Characters that count when matching: no spaces, one case, plain quotes. Matches genai/app/quotes.py. */
const compact = (text: string) =>
  [...text.normalize("NFKC")]
    .map((c) => LOOKALIKES[c] ?? c)
    .join("")
    .replace(/[\s\u00ad]/g, "")
    .toLowerCase();

export const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

/**
 * The HTML for each piece of text, with every marked quote wrapped in <mark>.
 *
 * A PDF breaks one sentence into many pieces, and its spacing differs from the
 * quote's. So the pieces are joined, compared without spaces, and each match is
 * mapped back to the characters it came from. Later marks win where they overlap.
 */
export const highlightPieces = (pieces: string[], marks: Mark[]): string[] => {
  let joined = "";
  const origins: [piece: number, char: number][] = [];
  pieces.forEach((piece, p) => {
    for (let c = 0; c < piece.length; c++) {
      const kept = compact(piece[c]);
      joined += kept;
      for (let i = 0; i < kept.length; i++) origins.push([p, c]);
    }
  });

  const classes: (string | undefined)[][] = pieces.map((piece) =>
    new Array(piece.length).fill(undefined),
  );
  for (const { quote, className } of marks) {
    const wanted = compact(quote);
    const start = wanted ? joined.indexOf(wanted) : -1;
    if (start < 0) continue;
    const [firstPiece, firstChar] = origins[start];
    const [lastPiece, lastChar] = origins[start + wanted.length - 1];
    for (let p = firstPiece; p <= lastPiece; p++) {
      const from = p === firstPiece ? firstChar : 0;
      const to = p === lastPiece ? lastChar : pieces[p].length - 1;
      classes[p].fill(className, from, to + 1);
    }
  }

  return pieces.map((piece, p) => {
    let html = "";
    for (let start = 0; start < piece.length; ) {
      let end = start + 1;
      while (end < piece.length && classes[p][end] === classes[p][start]) end++;
      const text = escapeHtml(piece.slice(start, end));
      const className = classes[p][start];
      html += className ? `<mark class="${className}">${text}</mark>` : text;
      start = end;
    }
    return html;
  });
};
