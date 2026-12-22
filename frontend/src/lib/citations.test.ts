import { describe, expect, it } from "vitest";
import { citationNumber, citedSentence, linkCitations } from "./citations";

describe("linkCitations", () => {
  it("links single, adjacent and grouped markers", () => {
    expect(linkCitations("A [1][2]. B [1, 2].", [1, 2])).toBe(
      "A [1](#cite-1)[2](#cite-2). B [1](#cite-1)[2](#cite-2).",
    );
  });

  it("leaves unknown numbers and real links alone", () => {
    const text = "See [9] and [1](https://example.com).";
    expect(linkCitations(text, [1])).toBe(text);
  });
});

it("tells citation links from normal ones", () => {
  expect(citationNumber("#cite-12")).toBe(12);
  expect(citationNumber("https://example.com")).toBeNull();
  expect(citationNumber(undefined)).toBeNull();
});

describe("citedSentence", () => {
  const passage =
    "7. Liability\n7.1 The Supplier's total liability is limited to the fees paid\nin the last 12 months. 7.2 The Supplier is not liable for loss of profit. 7.3 Nothing limits the liability of the Customer.";

  it("picks the sentence that the cited claim comes from", () => {
    const answer =
      "The cap is the fees paid in the last 12 months [1]. The Supplier isn't liable for loss of profit [2, 3].";
    expect(citedSentence(answer, 1, passage)).toContain("12 months");
    expect(citedSentence(answer, 3, passage)).toBe(
      "7.2 The Supplier is not liable for loss of profit.",
    );
  });

  it("falls back to the whole passage", () => {
    expect(citedSentence("Yes [1].", 1, passage)).toBe(passage);
  });
});
