import pytest

from app.llm import Usage, ask_json
from app.parsing import Page
from app.privacy import Mask, is_aadhaar, is_card
from app.review import DraftReview

CONTRACT = """This agreement is between Mr. Ravi Kumar Sharma, son of Shri Mohan Lal Sharma, residing at
14, Rose Lane, Indiranagar, Bengaluru 560038 ("the Tenant") and Acme Homes Private Limited ("the Landlord").
Phone: +91 98765 43210. Email: ravi.k@example.com. PAN: ABCPK1234L. Aadhaar No. 2345 6789 0124.
Rent of Rs. 18,000 is paid by UPI to acme@okbank. Mr. Sharma pays before 5 January 2027.
Ravi Kumar Sharma may end this agreement with 30 days' notice. RAVI KUMAR SHARMA signs below."""
SECRETS = ["Ravi", "RAVI", "Mohan", "Rose Lane", "98765", "ravi.k@", "ABCPK1234L", "2345 6789", "acme@okbank"]


def test_details_leave_and_come_back_exactly():
    mask = Mask.of([Page(CONTRACT, 1)])
    hidden = mask.hide(CONTRACT)
    assert not [secret for secret in SECRETS if secret in hidden]
    for kept in ("Acme Homes Private Limited", "18,000", "5 January 2027", "30 days"):
        assert kept in hidden
    # A name written in capitals comes back in its usual form.
    assert mask.show(hidden) == CONTRACT.replace("RAVI KUMAR SHARMA", "Ravi Kumar Sharma")
    assert mask.hide(hidden) == hidden


def test_part_of_a_name_belongs_to_the_same_person():
    mask = Mask.of([Page("Mr. Ravi Kumar lives here. Mr. Kumar pays. Mr. Ravi signs.", 1)])
    assert mask.hide("Mr. Kumar and Ravi Kumar") == "Mr. [PERSON_1a] and [PERSON_1]"
    assert mask.counts() == {"person": 1}


def test_check_digits():
    assert is_aadhaar("2345 6789 0124")
    assert not is_aadhaar("2345 6789 0125")
    assert is_card("4111 1111 1111 1111") and not is_card("4111 1111 1111 1112")


@pytest.mark.parametrize(
    "text",
    [
        "The Supplier may end this agreement at any time.",
        "Invoice 1234567890 of 12/11/2026 for Rs. 4,50,000",
        "Clause 7.2 and Schedule A apply to the Employee and the Company.",
    ],
)
def test_ordinary_words_stay(text):
    assert Mask.of([Page(text, 1)]).hide(text) == text


@pytest.mark.parametrize("size", [1, 3, 7, 50])
def test_a_placeholder_cut_in_half_is_still_replaced(size):
    mask = Mask.of([Page(CONTRACT, 1)])
    hidden = mask.hide(CONTRACT)
    pieces = [hidden[i : i + size] for i in range(0, len(hidden), size)]
    assert "".join(mask.show_stream(iter(pieces))) == mask.show(hidden)


def test_the_model_never_sees_them_but_the_reply_has_them(model):
    def answer(messages):
        body = messages[1]["content"]
        assert not [secret for secret in SECRETS if secret in body]
        quote = next(line for line in body.splitlines() if "may end this" in line)
        finding = {"clause": "termination", "risk": "low", "title": "t", "quote": quote, "why": "w"}
        return DraftReview(findings=[finding | {"suggestion": "", "wording": ""}])

    model.json[DraftReview] = answer
    usage = Usage.about([Page(CONTRACT, 1)])
    messages = [{"role": "system", "content": "Review."}, {"role": "user", "content": CONTRACT}]
    assert "Ravi Kumar Sharma may end" in ask_json(DraftReview, messages, usage).findings[0].quote
    assert "placeholders" in model.asked[0][1][0]["content"]
