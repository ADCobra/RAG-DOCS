"""Write a review as a Word or PDF file."""

import html
from io import BytesIO

import fitz
from docx import Document
from docx.shared import Pt, RGBColor
from pydantic import BaseModel

from app.dates import parse_date, show
from app.kinds import KINDS, KindName, Side

RISKS = {"high": ("High risk", "B3261E"), "medium": ("Medium risk", "8A5300"), "low": ("Low risk", "256043")}
RULES = {
    "broken": "Breaks your rule",
    "met": "Meets your rule",
    "unclear": "Unclear",
    "not_covered": "Not covered",
}
EFFECTS = {
    "conflicts": "Conflicts with the law",
    "limits": "Limited by the law",
    "follows": "Follows the law",
}
NOTE = "Written with the help of AI. It is not legal advice, so check important points with a lawyer."


class Report(BaseModel):
    title: str
    file_name: str
    kind: KindName
    side: Side
    findings: list[dict] = []
    missing: list[dict] = []
    rules: list[dict] = []
    law: dict | None = None
    events: list[dict] = []
    warnings: list[dict] = []
    email: dict | None = None


# Each block is (style, text). Both formats are written from the same list.
def blocks(report: Report) -> list[tuple[str, str]]:
    def place(page) -> str:
        return f" (page {page})" if page else ""

    kind = KINDS[report.kind]
    out = [
        ("title", report.title),
        ("small", f"{kind.label}. Reviewed for: {kind.side_label(report.side)}. {report.file_name}"),
    ]
    if report.warnings:
        out.append(("heading", "Warning: this document may be trying to mislead an AI review"))
        for w in report.warnings:
            what = "Hidden text" if w["kind"] == "hidden" else "Text addressed to an AI"
            out.append(("text", f"{what}{place(w['page'])}: \u201c{w['quote']}\u201d"))
    out.append(("heading", "Clauses"))
    for f in report.findings:
        out += [
            (f["risk"], f"{RISKS[f['risk']][0]}: {f['title']}"),
            *(
                ("quote", f"\u201c{' '.join(q['quote'].split())}\u201d{place(q['page'])}")
                for q in (f, *f.get("also", []))
            ),
            ("text", f["why"]),
        ]
        if f.get("suggestion"):
            out.append(("text", f"Ask for: {f['suggestion']}"))
        if f.get("wording"):
            out.append(("text", f"Suggested wording: {f['wording']}"))
    important = [m for m in report.missing if m.get("why")]
    if important:
        out.append(("heading", "Missing"))
        out += [("text", f"{m['label']}: {m['why']}") for m in important]
    if report.law and report.law["points"]:
        out.append(("heading", "Indian law"))
        for p in report.law["points"]:
            later = f" Applies from {show(parse_date(p['since'] + '-01'))}." if p.get("since") else ""
            out += [
                ("text", f"{EFFECTS[p['effect']]}: {p['title']}{place(p['page'])}. {p['why']}{later}"),
                (
                    "quote",
                    f"{p['act']}, section {p['section']}: \u201c{' '.join(p['law_quote'].split())}\u201d",
                ),
            ]
    if report.rules:
        out.append(("heading", "Your rules"))
        out += [
            ("text", f"{RULES[r['result']]}{place(r['page'])}: {r['rule']}. {r['why']}".strip())
            for r in report.rules
        ]
    if report.events:
        out.append(("heading", "Dates"))
        for e in report.events:
            working = f" ({e['working']})" if e.get("working") else ""
            out.append(("text", f"{show(parse_date(e['date']))}: {e['title']}{working}"))
    if report.email:
        out += [("heading", "Email to the other side"), ("text", f"Subject: {report.email['subject']}")]
        out += [("text", part) for part in report.email["body"].split("\n\n")]
    return [*out, ("small", NOTE)]


def as_docx(report: Report) -> bytes:
    document = Document()
    document.styles["Normal"].font.size = Pt(10.5)
    for style, text in blocks(report):
        if style == "title":
            document.add_heading(text, 0)
        elif style == "heading":
            document.add_heading(text, 1)
        elif style in RISKS:
            document.add_heading(text, 2).runs[0].font.color.rgb = RGBColor.from_string(RISKS[style][1])
        else:
            run = document.add_paragraph().add_run(text)
            run.italic = style == "quote"
            if style == "small":
                run.font.size = Pt(9)
    buffer = BytesIO()
    document.save(buffer)
    return buffer.getvalue()


CSS = """
body { font-family: sans-serif; font-size: 10pt; line-height: 1.4; }
h1 { font-size: 19pt; margin: 0 0 4pt; } h2 { font-size: 13pt; margin: 16pt 0 4pt; }
h3 { font-size: 10.5pt; margin: 11pt 0 2pt; } p { margin: 0 0 4pt; }
.quote { font-family: serif; } .small { font-size: 8.5pt; color: #55626f; }
"""


def as_pdf(report: Report) -> bytes:
    parts = []
    for style, text in blocks(report):
        safe = html.escape(text).replace("\n", "<br>")
        if style in RISKS:
            parts.append(f'<h3 style="color:#{RISKS[style][1]}">{safe}</h3>')
        else:
            tag = {"title": "h1", "heading": "h2"}.get(style)
            parts.append(f"<{tag}>{safe}</{tag}>" if tag else f'<p class="{style}">{safe}</p>')
    story = fitz.Story("".join(parts), user_css=CSS)
    page = fitz.paper_rect("a4")
    buffer = BytesIO()
    writer = fitz.DocumentWriter(buffer)
    more = True
    while more:
        device = writer.begin_page(page)
        more, _ = story.place(page + (56, 56, -56, -56))
        story.draw(device)
        writer.end_page()
    writer.close()
    with fitz.open("pdf", buffer.getvalue()) as document:
        document.subset_fonts()
        return document.tobytes(garbage=3, deflate=True)
