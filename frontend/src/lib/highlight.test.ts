import { expect, it } from "vitest";
import { highlightPieces } from "./highlight";

const mark = (quote: string, className = "x") => ({ quote, className });

it("marks only the quoted part of a line", () => {
  expect(highlightPieces(["Pay within 14 days or else."], [mark("within 14 days")])).toEqual([
    'Pay <mark class="x">within 14 days</mark> or else.',
  ]);
});

it("follows a quote across pieces, despite different spacing", () => {
  expect(
    highlightPieces(["Notice of ", "", "180", "days is needed"], [mark("of\n180 days")]),
  ).toEqual([
    'Notice <mark class="x">of </mark>',
    "",
    '<mark class="x">180</mark>',
    '<mark class="x">days</mark> is needed',
  ]);
});

it("treats curly quotes and ligatures as their plain forms", () => {
  expect(highlightPieces(["The Customer\u2019s \ufb01le"], [mark("customer's file")])).toEqual([
    'The <mark class="x">Customer\u2019s \ufb01le</mark>',
  ]);
});

it("lets the later mark win and ignores quotes that are not there", () => {
  expect(
    highlightPieces(["one two three"], [mark("one two three", "low"), mark("two", "active"), mark("nine")]),
  ).toEqual([
    '<mark class="low">one </mark><mark class="active">two</mark><mark class="low"> three</mark>',
  ]);
});

it("escapes the document's own HTML", () => {
  expect(highlightPieces([`<img src="x">`], [mark("img")])).toEqual([
    '&lt;<mark class="x">img</mark> src=&quot;x&quot;&gt;',
  ]);
});
