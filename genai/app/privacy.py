"""Keep personal details away from the AI.

Before any text leaves for an AI provider or for Pinecone, names, phone numbers,
identity numbers and the like are swapped for placeholders such as [PERSON_1].
The real values stay here and go back into the reply, so the user never notices.

Plain rules do this and not another AI, because that one would have to see the
details to find them. Numbers with a fixed form are found reliably, and those
with a check digit (Aadhaar, cards) are verified. Names have no fixed form. They
are found where contracts introduce people, as in "Mr Ravi Kumar" or "Ravi
Kumar, son of ...", and then hidden everywhere else in the contract too. A name
that is never introduced like that is missed. eval/privacy.py measures both.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from threading import Lock

from app.parsing import Page

PLACEHOLDER = re.compile(r"\[[A-Z]+_\d+[a-z]?\]")
NOTE = (
    "\nPersonal details have been replaced by placeholders such as [PERSON_1] or [PHONE_2]. "
    "Treat each as the detail it stands for, and copy it exactly as it is, brackets included."
)


def _digits(text: str) -> list[int]:
    return [int(c) for c in text if c.isdigit()]


def _times(a: int, b: int) -> int:
    """Multiplication in the dihedral group of order 10, which Aadhaar's Verhoeff check digit is built on."""
    turned = (a - b if a >= 5 else a + b) % 5
    return turned if (a < 5) == (b < 5) else turned + 5


_MOVE = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4]


def is_aadhaar(text: str) -> bool:
    total = 0
    for position, digit in enumerate(reversed(_digits(text))):
        for _ in range(position % 8):
            digit = _MOVE[digit]
        total = _times(total, digit)
    return total == 0


def is_card(text: str) -> bool:
    """The Luhn check that every payment card passes."""
    digits = _digits(text)[::-1]
    doubled = [sum(divmod(2 * d, 10)) for d in digits[1::2]]
    return 13 <= len(digits) <= 19 and (sum(digits[::2]) + sum(doubled)) % 10 == 0


def is_phone(text: str) -> bool:
    return 10 <= len(_digits(text)) <= 13


def anything(text: str) -> bool:
    return True


_DATE = r"\d{1,2}(?:st|nd|rd|th)?[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/., ]{1,2}\d{2,4}"
_AFTER = r"[\s:.\-#]*(?:(?i:no|number|num|is|code|id)\b[\s:.\-#]*){0,3}"

# Each kind: a pattern whose last group, or whole match, is the detail, and a check of its own.
# The order matters. An email address is taken before the UPI rule could take a part of it.
PATTERNS: list[tuple[str, re.Pattern, Callable[[str], bool]]] = [
    ("EMAIL", re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), anything),
    ("UPI", re.compile(r"(?<![\w.])[\w.-]{2,}@[a-z]{2,}\b(?!\.\w)", re.IGNORECASE), anything),
    ("GSTIN", re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[\dA-Z]\b"), anything),
    ("PAN", re.compile(r"\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b"), anything),
    ("CARD", re.compile(r"(?<![\d-])\d{4}(?:[ -]?\d{4}){2}[ -]?\d{1,7}(?![\d-])"), is_card),
    ("AADHAAR", re.compile(r"(?<![\d-])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\d-])"), is_aadhaar),
    # A mistyped number fails the check, but is still a detail when the text says what it is.
    ("AADHAAR", re.compile(rf"(?i:aadha?ar|uidai?|\u0906\u0927\u093e\u0930){_AFTER}((?:[\dXx][ -]?){{11}}\d)"), anything),
    ("ACCOUNT", re.compile(rf"(?i:\b(?:a/c|acct?|account|iban)){_AFTER}([A-Z]{{0,4}}\d[\d -]{{6,20}}\d)"), anything),
    ("IFSC", re.compile(r"\b[A-Z]{4}0[A-Z\d]{6}\b"), anything),
    ("PASSPORT", re.compile(rf"(?i:passport){_AFTER}([A-Z]\d{{7}}|\d{{9}})\b"), anything),
    ("VOTER", re.compile(r"\b[A-Z]{3}\d{7}\b"), anything),
    ("LICENCE", re.compile(rf"(?i:licen[cs]e|\bDL){_AFTER}([A-Z]{{2}}[ -]?\d{{2}}[ -]?\d{{4}}[ -]?\d{{7}})\b"), anything),
    ("SSN", re.compile(r"(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])"), anything),
    ("PHONE", re.compile(r"(?<![\w.])(?:\+|00)\d{1,3}[ -]?(?:\(?\d{2,5}\)?[ -]?){2,4}\d{2,4}(?!\w)"), is_phone),
    ("PHONE", re.compile(r"(?<![\w.,/-])(?:0|91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?![\w/-])"), anything),
    ("PHONE", re.compile(r"(?i:\b(?:phone|mobile|mob|tel|telephone|cell|fax|contact)\b)[\s:.\-]*(?:(?:no|number)\b[\s:.]*)?"
                         r"(\(?\d[\d ()-]{6,14}\d)"), anything),
    ("PHONE", re.compile(r"(?<![\w./-])\(?0\d{2,4}\)?[ -]\d{3,4}[ -]?\d{4}(?![\w/-])"), is_phone),
    ("BIRTHDATE", re.compile(rf"(?i:\b(?:date of birth|d\.?o\.?b\.?|born on)\b)[\s:.\-]*({_DATE})"), anything),
    # Up to the PIN code that ends an Indian address.
    ("ADDRESS", re.compile(r"(?i:\b(?:residing at|resident of|r/o|residential address(?: is)?|permanent address(?: is)?|"
                           r"home address(?: is)?))[\s:.\-]*([^;]{8,220}?\b\d{3}\s?\d{3})\b", re.DOTALL), anything),
]  # fmt: skip

# A word of a name: "Ravi", "KUMAR", "D'Souza", or an initial.
_WORD = r"(?:[A-Z](?:\.|(?=\s))|[A-Z][a-z]*['\u2019]?[A-Z]?[a-z]+(?:-[A-Z][a-z]+)?|[A-Z]{2,})"
_NAME = rf"{_WORD}(?:[ \t]*\n?[ \t]*{_WORD}){{0,3}}"
_FULL = rf"{_WORD}(?:[ \t]*\n?[ \t]*{_WORD}){{1,3}}"
_TITLE = r"(?:\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Shri|Sri|Smt|Kum|Kumari|MR|MRS|MS|DR|SHRI|SMT)\b\.?)"
TITLES = frozenset("mr mrs ms miss dr prof shri sri smt kum kumari late".split())  # noqa: SIM905
_CHILD = r"(?:(?:son|daughter|wife|husband|widow|SON|DAUGHTER|WIFE) (?:of|OF)|[SDWHC]/[oO]\.?)"
_ROLE = (
    r"(?:Employee|Executive|Tenant|Landlord|Lessor|Lessee|Licensor|Licensee|Consultant|Contractor|Freelancer|"
    r"Owner|Borrower|Guarantor|Director|Trainee|Intern|EMPLOYEE|EXECUTIVE|TENANT|LANDLORD|LESSOR|LESSEE|"
    r"LICENSOR|LICENSEE)"
)
_QUOTE = "[\"\u201c\u201d'\u2018\u2019]"
_DEVANAGARI = r"[\u0900-\u0963\u0966-\u097f]+"
INTRODUCED = [
    re.compile(rf"{_TITLE}\s*({_NAME})"),
    re.compile(rf"\b({_FULL}),?\s*{_CHILD}"),
    re.compile(rf"{_CHILD}\s*(?:(?:Late|late)\s+)?(?:{_TITLE}\s*)?({_NAME})"),
    re.compile(
        rf"\b({_FULL}),?\s*(?:\(?(?i:aged|age)\b|(?i:residing|resident of|r/o)\b|(?i:an? (?:adult|individual|indian))\b)"
    ),
    re.compile(
        rf"\b({_FULL}),?\s*\(\s*(?i:hereinafter[^()\"\u201c]{{0,60}})?(?i:the\s+)?{_QUOTE}(?i:the\s+)?{_ROLE}{_QUOTE}"
    ),
    re.compile(
        r"(?i:\b(?:(?:full |employee |tenant |landlord |candidate |witness )?name(?: of (?:the )?(?:employee|tenant|"
        rf"landlord|candidate|witness|lessor|lessee|licensee|licensor))?))[ \t]*[:\-][ \t]*(?:{_TITLE}\s*)?({_NAME})"
    ),
    re.compile(rf"\b{_ROLE}[ \t]*:[ \t]*(?:{_TITLE}\s*)?({_NAME})"),
    re.compile(rf"\b(?i:signed by|witnessed by|in the presence of)[ \t]*:?[ \t]*(?:{_TITLE}\s*)?({_NAME})"),
    re.compile(rf"\bDear\s+(?:{_TITLE}\s*)?({_NAME})\s*[,:\n]"),
    re.compile(
        rf"(?:\u0936\u094d\u0930\u0940\u092e\u0924\u0940|\u0936\u094d\u0930\u0940|\u0915\u0941\u092e\u093e\u0930\u0940|\u0921\u0949\.?)\s+({_DEVANAGARI}(?:\s+{_DEVANAGARI}){{0,1}})"
    ),
]

# Words that look like a name because contracts write them with a capital.
NOT_NAMES = frozenset(
    """a an and the this that these those of in on at by for from to with or as is are be it its his her he she they
    agreement contract deed lease licence license schedule annexure exhibit clause section article party parties
    company employer employee employees executive tenant landlord lessor lessee licensor licensee consultant contractor
    client customer supplier vendor owner director directors manager managing officer chief president chairman secretary
    board bank trust society limited ltd private pvt llp inc corp corporation co plc llc gmbh group holdings services
    solutions technologies technology systems industries enterprises consultants associates partners partnership firm
    india indian state government court high supreme act code rules date dated day month year name address signature
    signed witness witnesses whereas now therefore between sir madam team human resources hr all any each such no not
    january february march april may june july august september october november december monday tuesday wednesday
    thursday friday saturday sunday mumbai delhi bangalore bengaluru chennai kolkata hyderabad pune maharashtra
    karnataka gujarat""".split()  # noqa: SIM905
)
# Anything with one of these in it is an organisation, which is not a personal detail.
ORGANISATION = re.compile(
    r"\b(ltd|limited|pvt|llp|inc|corp|corporation|company|bank|trust|society|industries|enterprises|technologies|"
    r"solutions|services|group|university|college|ministry|department|board|court|association|foundation)\b",
    re.IGNORECASE,
)


def names_in(text: str) -> set[str]:
    """The people that a text introduces."""
    found = set()
    for pattern in INTRODUCED:
        for match in pattern.finditer(text):
            if ORGANISATION.search(match[1]) or ORGANISATION.match(text[match.end(1) :].lstrip(" ,")):
                continue
            words = match[1].split()
            # "Ravi Kumar Employee" and "The Tenant" lose the words that are not part of a name.
            while words and words[-1].strip(".,").lower() in NOT_NAMES:
                words.pop()
            while words and words[0].strip(".,").lower() in NOT_NAMES | TITLES:
                words.pop(0)
            if any(len(word.strip(".")) > 1 for word in words) and not any(
                w.lower() in NOT_NAMES for w in words
            ):
                found.add(" ".join(words))
    return found


def _same(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


class Mask:
    """The placeholders of one request, or of one upload. Threads may share it."""

    def __init__(self, known: dict[str, str] | None = None):
        self.values: dict[str, str] = {}  # placeholder: what it stands for
        self._placeholders: dict[tuple[str, str], str] = {}
        self._names: re.Pattern | None = None
        self._lock = Lock()
        for placeholder, value in (known or {}).items():
            self._remember(placeholder, value)
        self._learn()

    @classmethod
    def of(cls, *documents: Iterable[Page]) -> Mask:
        """Knows everyone that the documents introduce."""
        mask = cls()
        for pages in documents:
            mask.meet(names_in("\n".join(page.text for page in pages)))
        return mask

    def meet(self, names: Iterable[str]) -> None:
        """People to hide from now on."""
        # Longest first, so that "Kumar" can be tied to the "Ravi Kumar" it belongs to.
        for name in sorted(names, key=lambda name: (-len(name), name)):
            self._placeholder("PERSON", name)
        self._learn()

    def _remember(self, placeholder: str, value: str) -> None:
        self.values[placeholder] = value
        self._placeholders[placeholder[1:].split("_")[0], _same(value)] = placeholder

    def _learn(self) -> None:
        names = sorted((v for p, v in self.values.items() if p.startswith("[PERSON_")), key=len, reverse=True)

        def pattern(name: str) -> str:
            words = r"\s+".join(map(re.escape, name.split()))
            # One word alone could be an ordinary word too ("Grace", "grace period"), so its capital counts.
            return f"(?i:{words})" if " " in name else f"(?:{words}|{re.escape(name.upper())})"

        self._names = re.compile(rf"(?<!\w)(?:{'|'.join(map(pattern, names))})(?!\w)") if names else None

    def _placeholder(self, kind: str, value: str) -> str:
        with self._lock:
            key = kind, _same(value)
            if key in self._placeholders:
                return self._placeholders[key]
            numbers = [p for p in self.values if p.startswith(f"[{kind}_")]
            placeholder = ""
            if kind == "PERSON":
                # Part of a longer name: the same person, so the same number with a letter.
                words = set(key[1].split())
                whole = [p for p in numbers if words < set(_same(self.values[p]).split())]
                if len(whole) == 1 and whole[0][-2].isdigit():
                    used = sum(
                        p.startswith(whole[0][:-1]) and p[len(whole[0]) - 1].isalpha() for p in numbers
                    )
                    placeholder = f"{whole[0][:-1]}{chr(ord('a') + used)}]" if used < 26 else ""
            if not placeholder:
                highest = max((int(re.search(r"\d+", p)[0]) for p in numbers), default=0)
                placeholder = f"[{kind}_{highest + 1}]"
            self._remember(placeholder, value)
            return placeholder

    def hide(self, text: str) -> str:
        for kind, pattern, check in PATTERNS:

            def swap(match: re.Match, kind=kind, check=check) -> str:
                group = match.lastindex or 0
                value = match[group]
                if not check(value) or PLACEHOLDER.search(value):
                    return match[0]
                start, end = match.start(group) - match.start(), match.end(group) - match.start()
                return match[0][:start] + self._placeholder(kind, value) + match[0][end:]

            text = pattern.sub(swap, text)
        if self._names:
            text = self._names.sub(lambda match: self._placeholder("PERSON", match[0]), text)
        return text

    def show(self, text: str) -> str:
        return PLACEHOLDER.sub(lambda match: self.values.get(match[0], match[0]), text)

    def show_all(self, value):
        """The same for data: every text inside lists and dictionaries."""
        if isinstance(value, str):
            return self.show(value)
        if isinstance(value, dict):
            return {key: self.show_all(entry) for key, entry in value.items()}
        if isinstance(value, list):
            return [self.show_all(entry) for entry in value]
        return value

    def show_stream(self, pieces: Iterator[str]) -> Iterator[str]:
        """For text that arrives in pieces, which can cut a placeholder in half."""
        waiting = ""
        for piece in pieces:
            waiting += piece
            start = waiting.rfind("[")
            # Held back only while it can still become a placeholder.
            cut = (
                start
                if start >= 0 and re.fullmatch(r"\[[A-Z]{0,10}(_\d{0,4}[a-z]?)?", waiting[start:])
                else None
            )
            ready, waiting = (waiting[:cut], waiting[cut:]) if cut is not None else (waiting, "")
            if ready:
                yield self.show(ready)
        if waiting:
            yield self.show(waiting)

    def counts(self) -> dict[str, int]:
        """How many different details of each kind were hidden. "Kumar" and "Ravi Kumar" are one person."""
        whole = {re.sub(r"[a-z]\]$", "]", placeholder) for placeholder in self.values}
        return dict(Counter(p[1:].split("_")[0].lower() for p in sorted(whole)))
