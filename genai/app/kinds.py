"""Kinds of contract: who the two sides are, what to check, and what should not be missing."""

from dataclasses import dataclass, field
from typing import Literal

CHECKLIST = {
    "renewal": ("Renewal", "automatic renewal, how long it renews for, the notice needed to stop it"),
    "termination": ("Termination", "who can end the contract, when, and with how much notice"),
    "early_exit": ("Early exit", "whether my side can end the contract early without the other side's fault"),
    "payment": ("Payment", "when payment is due, late fees, refunds, minimum spend"),
    "price_changes": ("Price changes", "whether and how prices, rent or pay can change"),
    "liability": ("Liability", "what each side can owe, and what is excluded"),
    "liability_cap": ("Cap on what you owe", "the most that my side can be made to pay"),
    "indemnity": ("Indemnity", "who covers claims made by third parties"),
    "ip": ("Intellectual property", "who owns the work, the data and anything built from them"),
    "confidentiality": ("Confidentiality", "what must be kept secret and for how long"),
    "data_protection": ("Data protection", "personal data, security, breach notices"),
    "restrictions": ("Restrictions", "exclusivity, non-compete and non-solicitation"),
    "assignment": ("Assignment", "whether the contract can be handed to someone else"),
    "disputes": ("Law and disputes", "governing law, courts, arbitration"),
    # Rental
    "deposit": ("Deposit", "how much, where it is held, deductions, when it comes back"),
    "repairs": ("Repairs", "who fixes and pays for what, and how quickly"),
    "entry": ("Landlord's entry", "when the landlord may come in, and with how much notice"),
    "use": ("Use of the home", "guests, pets, subletting, alterations, house rules"),
    # Employment
    "pay": ("Pay", "salary, bonus, overtime, deductions, when it is paid"),
    "hours": ("Hours and place", "working hours, location, on-call, whether they can be changed"),
    "leave": ("Leave", "holiday, sick leave, parental leave"),
    "probation": ("Probation", "how long it lasts and what is different during it"),
    "repayment": ("Repayment and bonds", "training bonds, clawbacks, penalties for leaving early"),
    # Non-disclosure
    "exclusions": ("Exclusions", "public, already known or independently developed information"),
    "permitted_use": ("Permitted use", "what the information may be used for, and who may see it"),
    "return": ("Return of information", "giving back or destroying it at the end"),
    # Freelance
    "scope": ("Scope", "what must be delivered, by when, and how changes are priced"),
    "acceptance": ("Acceptance", "how work is approved, rounds of revisions, what happens if it is rejected"),
    # Website terms
    "unilateral_changes": ("Changes to the terms", "whether the terms can change, and how you are told"),
    "content_licence": ("Your content", "what the company may do with what you post or upload"),
    "data_sharing": ("Data sharing", "what is collected, who it is shared with or sold to, tracking"),
    "suspension": ("Closing your account", "when the company can suspend or delete the account"),
}
Clause = Literal[*CHECKLIST]

# If a contract uses these words, it says something about the subject, so nobody may call it missing.
# Early exit and a cap on what you owe are left out: the words may be about the other side only.
SIGNS: dict[str, str] = {
    "renewal": r"\brenew",
    "termination": r"\bterminat|\bend this (?:agreement|contract)",
    "liability": r"\bliab(?:le|ility)",
    "indemnity": r"\bindemni",
    "ip": r"\bintellectual property|\bcopyright",
    "confidentiality": r"\bconfidential",
    "data_protection": r"\bpersonal (?:data|information)|\bdata protection|\b(?:security|data) breach",
    "restrictions": r"\bexclusiv(?!e jurisdiction)|\bnon-?(?:compete|solicit)|\bnot (?:compete|solicit)",
    "assignment": r"\bassign(?:s|ed|ment)?\b|\btransfer this (?:agreement|contract)",
    "disputes": r"\bgoverned by|\bgoverning law|\bjurisdiction|\barbitrat",
    "deposit": r"\bdeposit",
    "repairs": r"\brepair",
    "leave": r"\b(?:annual|sick|paid|maternity|parental) leave|\bholiday",
    "probation": r"\bprobation",
}

Risk = Literal["high", "medium", "low"]
Side = Literal["customer", "supplier"]  # the side that pays, and the side that is paid


@dataclass(frozen=True)
class Kind:
    label: str
    customer: tuple[str, str]  # short name, description for the model
    supplier: tuple[str, str]
    checks: tuple[str, ...]
    expected: dict[str, str] = field(default_factory=dict)  # why it matters when it isn't there

    def side(self, side: Side) -> str:
        return (self.customer if side == "customer" else self.supplier)[1]

    def side_label(self, side: Side) -> str:
        return (self.customer if side == "customer" else self.supplier)[0]


NO_EXIT = "Without one, you may be tied in until the contract ends."
NO_CAP = "Without a cap, there is no limit on what you could be made to pay."
NO_LAW = "Without it, both sides may argue about which country's law applies."

KINDS = {
    "services": Kind(
        "Service agreement",
        ("Customer", "the customer: the party that pays and receives the goods or services"),
        ("Supplier", "the supplier: the party that is paid and provides the goods or services"),
        ("renewal", "termination", "early_exit", "payment", "price_changes", "liability", "liability_cap",
         "indemnity", "ip", "confidentiality", "data_protection", "restrictions", "assignment", "disputes"),
        {"early_exit": NO_EXIT, "liability_cap": NO_CAP, "disputes": NO_LAW,
         "data_protection": "Nothing says how personal data is protected or when you hear about a breach."},
    ),
    "rental": Kind(
        "Rental agreement",
        ("Tenant", "the tenant: the party that rents and pays"),
        ("Landlord", "the landlord: the party that owns the property and receives rent"),
        ("payment", "price_changes", "deposit", "repairs", "entry", "use", "renewal", "termination",
         "early_exit", "liability", "disputes"),
        {"deposit": "Nothing says when the deposit comes back or what can be taken from it.",
         "repairs": "Nothing says who must fix things that break.",
         "entry": "Nothing limits when the landlord can come in.",
         "early_exit": NO_EXIT},
    ),
    "employment": Kind(
        "Job offer or employment contract",
        ("Employer", "the employer: the party that hires and pays"),
        ("Employee", "the employee: the party that works and is paid"),
        ("pay", "hours", "leave", "probation", "termination", "repayment", "restrictions", "ip",
         "confidentiality", "price_changes", "disputes"),
        {"pay": "Nothing states the salary or when it is paid.",
         "leave": "Nothing states how much holiday or sick leave there is.",
         "termination": "Nothing states how much notice each side must give.",
         "hours": "Nothing states the working hours or the place of work."},
    ),
    "nda": Kind(
        "Non-disclosure agreement",
        ("Receiving side", "the party that receives confidential information and must protect it"),
        ("Disclosing side", "the party that shares its confidential information"),
        ("confidentiality", "exclusions", "permitted_use", "return", "termination", "restrictions",
         "liability", "liability_cap", "disputes"),
        {"exclusions": "Information that is public or already known should not be covered.",
         "confidentiality": "Nothing states what is confidential or for how long.",
         "return": "Nothing says what happens to the information at the end.",
         "disputes": NO_LAW},
    ),
    "freelance": Kind(
        "Freelance contract",
        ("Client", "the client: the party that orders and pays for the work"),
        ("Freelancer", "the freelancer: the party that does the work and is paid"),
        ("scope", "acceptance", "payment", "ip", "termination", "early_exit", "liability", "liability_cap",
         "indemnity", "confidentiality", "restrictions", "disputes"),
        {"scope": "Nothing defines what must be delivered, so extra work is hard to refuse or charge for.",
         "payment": "Nothing states the price or when it is paid.",
         "ip": "Nothing says who owns the finished work.",
         "acceptance": "Nothing says how work is approved or how many revisions are included.",
         "liability_cap": NO_CAP},
    ),
    "terms": Kind(
        "Website terms",
        ("You", "an ordinary person who is about to accept these terms"),
        ("The company", "the company that wrote the terms"),
        ("data_sharing", "content_licence", "unilateral_changes", "suspension", "renewal", "payment",
         "price_changes", "liability", "disputes"),
    ),
}  # fmt: skip
KindName = Literal[*KINDS]

Language = Literal["en", "hi"]
STYLE = "Write for someone with no legal training: short sentences and everyday words."
LANGUAGES = {
    "en": STYLE,
    "hi": f"{STYLE}\nWrite every explanation in simple, everyday Hindi in Devanagari script. "
    "Quotes and suggested contract wording stay in the language of the contract.",
}
