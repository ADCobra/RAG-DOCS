"""How many personal details are found, and how often something harmless is hidden.

    uv run python -m eval.privacy

No key is needed, because no AI takes part. The texts below were made up for
this test, with details in them that belong to nobody. Several are written so
that the rules should struggle. After the first run three gaps in the rules were
closed (labels such as "Tenant: ...", "Signed by ...", and landlines), so this shows
what the rules cover now, not how they do on contracts they have never met. The contracts of the accuracy test, which hold
no personal details except where they say so, count what is hidden for nothing.
"""

import re
from collections import defaultdict

from app.parsing import Page
from app.privacy import Mask

# (text, the details in it as (kind, detail))
CASES = [
    ("This lease is made between Mrs. Anita Desai and Mr. Farhan Qureshi.",
     [("name", "Anita Desai"), ("name", "Farhan Qureshi")]),
    ("Suresh Babu, S/o Late Krishna Babu, aged 42 years, hereinafter called the Licensor",
     [("name", "Suresh Babu"), ("name", "Krishna Babu")]),
    ("Priya Nair (\u201cthe Employee\u201d) joins on 1 March 2027.", [("name", "Priya Nair")]),
    ("Name: Gurpreet Singh Bedi\nDesignation: Engineer", [("name", "Gurpreet Singh Bedi")]),
    ("Dear Meenakshi,\nWe are pleased to offer you the post of analyst.", [("name", "Meenakshi")]),
    ("श्री रमेश वर्मा और श्रीमती सुनीता वर्मा के बीच यह अनुबंध है।", [("name", "रमेश वर्मा"), ("name", "सुनीता वर्मा")]),
    ("Dr. A. P. Menon will act as consultant.", [("name", "Menon")]),
    ("The Tenant, Joseph D'Souza, residing at Flat 3B, Sea View, Carter Road, Mumbai 400050, agrees.",
     [("name", "Joseph D'Souza"), ("address", "Flat 3B, Sea View")]),
    # Names that nothing introduces, which the rules can be expected to miss.
    ("Signed by Kavita Rao in the presence of Imran Sheikh.", [("name", "Kavita Rao"), ("name", "Imran Sheikh")]),
    ("The keys were handed to Lakshmi on Monday.", [("name", "Lakshmi")]),
    ("Contact Arjun Mehta for repairs.", [("name", "Arjun Mehta")]),
    ("Tenant: Rohit Verma. Landlord: Neha Kapoor.", [("name", "Rohit Verma"), ("name", "Neha Kapoor")]),
    ("Call +91-98200 12345 or 022-2345 6789.", [("phone", "98200 12345"), ("phone", "2345 6789")]),
    ("Mobile No. 9820012345, WhatsApp 91 7012345678", [("phone", "9820012345"), ("phone", "7012345678")]),
    ("Telephone: (080) 4123 4567", [("phone", "4123 4567")]),
    ("Reach her at p.nair_77@mail.example.co.in.", [("email", "p.nair_77@mail.example.co.in")]),
    ("Rent is paid by UPI to anita.desai@okhdfc.", [("upi", "anita.desai@okhdfc")]),
    ("PAN AAAPZ1234C and GSTIN 27AAAPZ1234C1Z5", [("pan", "AAAPZ1234C and"), ("gstin", "27AAAPZ1234C1Z5")]),
    ("Aadhaar: 2345-6789-0124", [("aadhaar", "2345-6789-0124")]),
    ("holding UIDAI number 234567890124", [("aadhaar", "234567890124")]),
    ("Aadhaar no. XXXX XXXX 0124", [("aadhaar", "0124")]),
    ("Passport No: M1234567, Voter ID ABC1234567", [("passport", "M1234567"), ("voter", "ABC1234567")]),
    ("Salary goes to account no. 50100234567891, IFSC HDFC0001234.",
     [("account", "50100234567891"), ("ifsc", "HDFC0001234")]),
    ("Driving licence MH12 20110012345", [("licence", "20110012345")]),
    ("Date of birth: 14/08/1991", [("birth date", "14/08/1991")]),
    ("Permanent address: 7 Temple Street, Mylapore, Chennai - 600004", [("address", "7 Temple Street")]),
    ("She lives in 22 Park Street, Kolkata.", [("address", "22 Park Street")]),
    ("Card 4111 1111 1111 1111 is charged monthly.", [("card", "4111 1111 1111 1111")]),
]  # fmt: skip
NO_FIXED_FORM = "name", "address"


def main() -> None:
    from eval.run import contract_pages, load_labels

    found, missed = defaultdict(lambda: [0, 0]), []
    for text, details in CASES:
        hidden = Mask.of([Page(text, 1)]).hide(text)
        for kind, detail in details:
            gone = detail not in hidden
            found[kind][0] += gone
            found[kind][1] += 1
            if not gone:
                missed.append(f"{kind}: {detail!r} in {text!r}")
    for kind, (right, of) in sorted(found.items()):
        print(f"{kind:12} {right} of {of}")
    for label, kinds in (
        ("Names and addresses", [k for k in found if k in NO_FIXED_FORM]),
        ("Everything with a fixed form", [k for k in found if k not in NO_FIXED_FORM]),
    ):
        print(f"{label}: {sum(found[k][0] for k in kinds)} of {sum(found[k][1] for k in kinds)}")
    print("\nMissed:", *missed, sep="\n  ")

    words, wrong = 0, []
    for contract in dict.fromkeys(label["contract"] for label in load_labels()):
        pages = contract_pages(contract)
        mask = Mask.of(pages)
        for page in pages:
            mask.hide(page.text)
            words += len(re.findall(r"\w+", page.text))
        wrong += [f"{contract}: {value!r}" for value in mask.values.values()]
    print(f"\nHidden in the test contracts, {words:,} words, to be judged by eye:", *wrong, sep="\n  ")


if __name__ == "__main__":
    main()
