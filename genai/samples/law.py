"""Copy the sections of Indian law that contracts are checked against.

    uv run python -m samples.law

The words come from India Code (https://indiacode.gov.in), the government's own
database of Acts, and are never typed by hand or written by an AI. The result is
app/law.json. Run this again from time to time, and look at the difference: a
changed text means that the law changed, and that the note below needs a look.

The notes say how courts read a section, which its words alone don't show. They
were written from published case summaries and have not been checked by a lawyer.
"""

import html
import json
import re
import urllib.request
from datetime import date
from pathlib import Path

SOURCE = "https://indiacode.gov.in/server/api/core/items/"
PAGE = "https://indiacode.gov.in/items/"
FIELDS = ("section_number", "repealed", "section_page_note")
TARGET = Path(__file__).parent.parent / "app" / "law.json"

CONTRACT = "Indian Contract Act, 1872"
PROPERTY = "Transfer of Property Act, 1882"
REGISTRATION = "Registration Act, 1908"
WAGES = "Code on Wages, 2019"
SOCIAL = "Code on Social Security, 2020"
SAFETY = "Occupational Safety, Health and Working Conditions Code, 2020"
ARBITRATION = "Arbitration and Conciliation Act, 1996"
COPYRIGHT = "Copyright Act, 1957"
CONSUMER = "Consumer Protection Act, 2019"
SMALL = "Micro, Small and Medium Enterprises Development Act, 2006"
DATA = "Digital Personal Data Protection Act, 2023"
RELIEF = "Specific Relief Act, 1963"

EVERY = ["services", "rental", "employment", "nda", "freelance", "terms"]
WORK = "It came into force on 21 November 2025. States make their own detailed rules."
LATER = (
    "This section only applies from May 2027, 18 months after the government's notification of November 2025."
)

# id: (India Code's id, Act, section, kinds of contract, parts to keep as (from, up to), note)
# Without parts, everything before the illustrations is kept.
SECTIONS = {
    "contract-27": (
        "a49a0fd9-4c6e-4f6d-b655-62ad12e3f2a9", CONTRACT, "27",
        ["services", "employment", "nda", "freelance"], [("Every agreement", "* * *")],
        "Courts treat a ban on competing after the contract ends as void, even a short or local one "
        "(Superintendence Company v. Krishan Murgai, 1980; Percept D'Mark v. Zaheer Khan, 2006). A ban while the "
        "contract runs is normally allowed, and so is a bond that asks for a sum when an employee leaves early "
        "(Vijaya Bank v. Prashant Narnaware, 2025). Duties of secrecy are a different matter and stay valid.",
    ),
    "contract-28": (
        "b15e7389-7b4e-409d-ab4d-9804ad1449b2", CONTRACT, "28", EVERY, [("Every agreement", "* * *")],
        "A clause may choose one of several courts that could hear the case, and may send disputes to arbitration. "
        "It may not shut a party out of every court, or set a shorter time to claim than the law gives.",
    ),
    "contract-74": (
        "457aacbc-644b-4202-a3cb-1bc539e60bdd", CONTRACT, "74", EVERY, [("When a contract", "Exception.--")],
        "The sum in the contract is the most that a court will award, not what it must award. Courts also apply this "
        "to deposits that are kept as a penalty (Kailash Nath Associates v. Delhi Development Authority, 2015).",
    ),
    "property-106": (
        "5c04ab0a-4740-4499-8347-90a8adc99e5e", PROPERTY, "106", ["rental"], [("(1) In the absence", "(2)")],
        "This is only what applies when the contract says nothing about notice. A contract may agree on another period.",
    ),
    "property-107": (
        "e80002e9-7ca1-4c2f-8a46-d52409a735a7", PROPERTY, "107", ["rental"], [("A lease", "Where a lease")],
        "This is why many home rentals run for 11 months. A licence to occupy is not a lease, and some states, such "
        "as Maharashtra, want those registered too.",
    ),
    "property-108": (
        "3cd3ad04-24c9-49b8-86a3-22c8d72d2334", PROPERTY, "108", ["rental"],
        [("In the absence", "(A)"), ("(c) the lessor shall", "The benefit"), ("(f) if the lessor", "(g)"),
         ("(j) the lessee may", "nothing in this"), ("(m) the lessee", "(n)")],
        "These rules only fill the gaps. A contract may agree on something else, for example no subletting. State rent "
        "laws can give tenants more, and those can't always be signed away.",
    ),
    "registration-17": (
        "f77f0426-ad1a-49ac-bec4-25eb07529625", REGISTRATION, "17", ["rental"],
        [("(1) The following documents shall be registered", ", if the property"), ("(d) leases", "(e)")],
        "Many states ask for more than this, so check the rule where the home is.",
    ),
    "registration-49": (
        "59526871-c03b-40a9-a35d-e0adff5b1bfc", REGISTRATION, "49", ["rental"], [("No document", "Provided")], "",
    ),
    "wages-17": (
        "b9485c36-2ab6-4c6f-9de0-37455777b6f0", WAGES, "17", ["employment"], [("(1) The employer", "(3)")], WORK,
    ),
    "wages-18": (
        "e280b996-d22b-492e-8adb-a2da1b83f9e4", WAGES, "18", ["employment"],
        [("(1) Notwithstanding", "(b) any loss"), ("(2) Deductions", "(d) deductions for house"), ("(3) Not", "(4)")],
        f"{WORK} The full section lists more purposes, such as tax, provident fund, loans and advances.",
    ),
    "wages-60": (
        "7a93dd74-c0ba-42cb-b753-ba4d340edf8a", WAGES, "60", ["employment"], [], WORK,
    ),
    "social-53": (
        "b855c1d7-e599-4d97-9eda-f34e1b2f07ec", SOCIAL, "53", ["employment"],
        [("(1) Gratuity", "Provided that in case"), ("(2) For every", "Provided")],
        f"{WORK} People on a fixed-term contract don't need the five years.",
    ),
    "social-60": (
        "5441f598-3a33-40a8-939e-0a9e09c485d3", SOCIAL, "60", ["employment"],
        [("(1) Subject", "Explanation"), ("(3) The maximum", "Provided further")], WORK,
    ),
    "safety-25": (
        "df7d824f-1e84-4dfd-93cc-23120b36043d", SAFETY, "25", ["employment"], [("(1) No worker", "(b)")],
        f"{WORK} It protects a \u201cworker\u201d, which leaves out managers and better-paid supervisors.",
    ),
    "safety-32": (
        "3853a8f1-bff4-4ad9-b61a-6fb10920ba10", SAFETY, "32", ["employment"], [("(1) Every worker", "(iii)")],
        f"{WORK} It protects a \u201cworker\u201d, which leaves out managers and better-paid supervisors.",
    ),
    "arbitration-12": (
        "22c2e393-5de6-47aa-8365-63c4d602b71f", ARBITRATION, "12", EVERY, [("(5) Notwithstanding", "")],
        "The Seventh Schedule covers people who work for, advise or are closely tied to one side. The Supreme Court has "
        "also ruled against clauses that let one side alone choose the only arbitrator (Perkins Eastman Architects v. "
        "HSCC, 2019; Central Organisation for Railway Electrification v. ECI SPIC SMO MCML, 2024).",
    ),
    "copyright-17": (
        "f3d96155-df1b-4269-9c18-b9ab53cbbdc2", COPYRIGHT, "17", ["employment", "freelance", "services"],
        [("Subject to", "Provided that"), ("(c) in the case", "(cc)")],
        "A freelancer is not an employee, so they own the work until they hand the rights over in writing.",
    ),
    "copyright-18": (
        "1cc9bad0-c699-44b7-97c3-cd22f1e4bcc1", COPYRIGHT, "18", ["freelance", "services"],
        [("(1) The owner", "Provided also")], "",
    ),
    "copyright-19": (
        "dd7283ba-4b1c-42ca-9703-6b060c21e106", COPYRIGHT, "19", ["freelance", "services"],
        [("No assignment", "(7)")],
        "So a transfer that names no period ends after five years, and one that names no place covers India only.",
    ),
    "consumer-2-46": (
        "a601b993-e93b-4355-b727-924747c0fe46", CONSUMER, "2(46)", ["terms", "services"],
        [("(46) \u201cunfair contract\u201d", "(47)")],
        "It only protects consumers, who buy for themselves and not to resell or for a business.",
    ),
    "consumer-34": (
        "c4a8f150-07c4-4c24-990e-214f83c1c68c", CONSUMER, "34", ["terms"], [("(2) A complaint", "(3)")],
        "So a consumer can complain where they live, whatever court the terms name.",
    ),
    "consumer-49": (
        "d90696bb-3fb7-4afa-a526-a3b65b72dc3d", CONSUMER, "49", ["terms", "services"], [("(2) Without", "")], "",
    ),
    "small-15": (
        "8262cc6e-b6eb-458a-bd51-8bb2d2fa2789", SMALL, "15", ["freelance", "services"], [],
        "It protects suppliers that are registered as a micro or small enterprise, which freelancers can be.",
    ),
    "small-16": (
        "4c1531ca-bde5-4c27-b3c4-52bfedee2c88", SMALL, "16", ["freelance", "services"], [],
        "It protects suppliers that are registered as a micro or small enterprise, which freelancers can be.",
    ),
    "data-6": (
        "873b8099-5c49-48cc-978e-27a6af264dcf", DATA, "6", ["terms"],
        [("(1) The consent", "Illustration"), ("(4) Where consent", "(5)")], LATER,
    ),
    "data-8": (
        "a375f206-ad0c-49f8-bc11-70035dc0f388", DATA, "8", ["terms", "services"],
        [("(1) A Data", "(2)"), ("(5) A Data", "(7)")], LATER,
    ),
    "relief-14": (
        "c698465a-bf35-442b-bcef-f2eb957cb280", RELIEF, "14", ["employment", "freelance"], [],
        "So nobody can be ordered to keep working. The other side can only ask for money.",
    ),
}  # fmt: skip


def plain(source: str) -> str:
    """The words of a section without the website's markup and footnote numbers."""
    text = re.sub(r"<sup>.*?</sup>", "", source, flags=re.DOTALL)
    text = re.sub(r"<(?:br|/p|/div|/tr|/li)[^>]*>", "\n", text)
    text = html.unescape(re.sub(r"<[^>]+>", "", text)).replace("\u00a0", " ")
    # The site writes a dash as two or three hyphens, and its quotes come in every style.
    text = re.sub(r"[ \t]*-{2,3}[ \t]*", " \u2014 ", text)
    text = re.sub(r"[\[\]]", "", text)  # these only mark what an amendment added
    text = re.sub(r"[\"\u201c\u201d]([^\"\u201c\u201d]+)[\"\u201c\u201d]", "\u201c\\1\u201d", text)
    return re.sub(r"\s*\n\s*", "\n", re.sub(r"[ \t]+", " ", text)).strip()


def cut(text: str, parts: list[tuple[str, str]], name: str) -> str:
    """The parts between two markers. Fails when one is gone, because then the law has changed."""
    if not parts:
        return text
    kept = []
    for start, end in parts:
        begin = text.find(start)
        stop = text.find(end, begin + len(start)) if end else len(text)
        if begin < 0 or stop < 0:
            raise SystemExit(
                f"{name}: the text no longer has {start!r} followed by {end!r}. Look at what changed."
            )
        kept.append(text[begin:stop].strip())
    return "\n\u2026\n".join(kept)


def main() -> None:
    sections = {}
    for name, (item, act, number, kinds, parts, note) in SECTIONS.items():
        with urllib.request.urlopen(SOURCE + item, timeout=30) as response:
            about = json.load(response)["metadata"]
        first = {key: about[f"dc.identifier.{key}"][0]["value"] for key in FIELDS}
        number_there, repealed = first["section_number"], first["repealed"]
        if repealed != "false" or number.split("(")[0] != number_there:
            raise SystemExit(f"{name}: India Code now has section {number_there}, repealed: {repealed}")
        title = about["dc.title"][0]["value"].strip(" .")
        dashed = [tuple(re.sub(r"\s*-{2,3}", " \u2014", marker) for marker in part) for part in parts]
        sections[name] = {
            "act": act,
            "section": number,
            "title": title[0].upper() + title[1:],
            "text": cut(plain(first["section_page_note"]), dashed, name),
            "note": note,
            "kinds": kinds,
            "url": PAGE + item,
            **({"from": "2027-05"} if note == LATER else {}),
        }
        print(f"{act}, section {number}: {len(sections[name]['text'])} characters")
    made = {"checked_on": date.today().isoformat(), "sections": sections}
    TARGET.write_text(json.dumps(made, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
