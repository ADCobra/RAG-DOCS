"""The check that stops a change from lowering the scores."""

import json

import pytest

from app.review import DraftReview
from eval import gate, run
from eval.scoring import case_score
from tests.test_contracts import finding

ALL = [score for scores in gate.PARTS.values() for score in scores]


def results(passed, of=50):
    return {f"q{n:02}": n < passed for n in range(of)}


def accepted(**scores):
    """Every score at 50 of 50, except the ones given."""
    return {score: scores.get(score, results(50)) for score in ALL}


def measured(*runs):
    """Stands in for running the tests. Each run gives the number passed for "Correct answers"."""
    runs, asked = list(runs), []

    def measure(part, workers):
        asked.append(part)
        found = {score: results(50) for score in gate.PARTS[part]}
        if part == "answers":
            found["Correct answers"] = runs.pop(0)
        return found

    return measure, asked


def fallen(accepted, measure):
    return [line["score"] for line in gate.check(accepted, measure=measure) if gate.fell(line)]


@pytest.mark.parametrize("of, now, fell", [(50, 49, False), (50, 48, True), (7, 6, False), (7, 5, True)])
def test_one_lost_test_is_allowed_and_two_are_not(of, now, fell):
    assert gate.fell(gate.compare("s", results(of, of), results(now, of))) is fell


def test_a_long_test_may_lose_three_in_a_hundred():
    assert not gate.fell(gate.compare("s", results(200, 200), results(194, 200)))
    assert gate.fell(gate.compare("s", results(200, 200), results(193, 200)))


def test_a_drop_has_to_show_up_twice():
    measure, asked = measured(results(40), results(50))
    assert fallen(accepted(), measure) == []
    assert asked.count("answers") == 2 and asked.count("reviews") == 1
    measure, _ = measured(results(40), results(41))
    assert fallen(accepted(), measure) == ["Correct answers"]


def test_new_tests_that_fail_are_not_a_drop():
    harder = results(50) | {f"new{n}": False for n in range(9)}
    line = gate.compare("s", results(50), harder)
    assert not gate.fell(line) and (line["of"], line["added"]) == (50, 9)
    assert not gate.fell(gate.compare("s", {}, results(0)))


def test_the_report_names_what_changed():
    line = gate.compare("Correct answers", results(3, 5), results(2, 5) | {"q04": True})
    text = gate.as_markdown([line], {"date": "2027-01-01", "model": "m"})
    assert "| Correct answers | 60% (3/5) | 60% (3/5) | ok |" in text
    assert "lost: q02" in text and "won: q04" in text


class TestCommand:
    @pytest.fixture(autouse=True)
    def setup(self, monkeypatch, tmp_path):
        self.file = tmp_path / "accepted.json"
        monkeypatch.setattr(gate, "ACCEPTED", self.file)
        monkeypatch.setattr("sys.argv", ["gate"])
        for key in gate.KEYS:
            monkeypatch.setenv(key, "x")

    def accept(self):
        self.file.write_text(json.dumps({"date": "2027-01-01", "model": "m", "results": accepted()}))

    def test_it_says_so_when_there_is_nothing_to_compare_with(self, capsys):
        assert gate.main() == 0
        assert "::warning::Not measured" in capsys.readouterr().out

    def test_it_fails_when_it_cannot_measure(self, monkeypatch, capsys):
        self.accept()
        monkeypatch.delenv("GOOGLE_API_KEY")
        assert gate.main() == 1
        assert "GOOGLE_API_KEY not set" in capsys.readouterr().out

    @pytest.mark.parametrize("now, code", [(49, 0), (30, 1)])
    def test_the_exit_code_blocks_a_worse_change(self, monkeypatch, capsys, tmp_path, now, code):
        self.accept()
        measure, _ = measured(results(now), results(now))
        monkeypatch.setattr(gate.check, "__defaults__", (2, measure))
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))
        assert gate.main() == code
        assert ("Accuracy fell: Correct answers" in capsys.readouterr().out) == bool(code)
        assert "| Correct answers | 100% (50/50)" in (tmp_path / "summary.md").read_text()


class TestReportedMistakes:
    clause = "The Customer shall pay each invoice within 30 days of receiving it."

    @pytest.mark.parametrize(
        "expected, risks, right",
        [
            ("none", [], True),
            ("none", ["low"], True),
            ("low", ["medium"], False),
            ("medium", ["low", "medium"], True),
            ("medium", ["high"], False),
            ("high", [], False),
        ],
    )
    def test_scoring(self, expected, risks, right):
        findings = [{"risk": risk, "quote": self.clause} for risk in risks]
        assert case_score(findings, {"clauses": [self.clause], "expected": expected}) is right

    def test_a_pair_is_scored_by_what_is_said_about_the_pair(self):
        pair = {"clauses": [self.clause, "Invoices are sent yearly in advance."], "expected": "high"}
        assert not case_score([{"risk": "high", "quote": self.clause}], pair)
        assert case_score([{"risk": "high", "quote": self.clause, "also": [{"quote": "x"}]}], pair)

    def test_each_case_is_reviewed_on_its_own(self, model, monkeypatch):
        case = {"id": "a", "kind": "rental", "side": "customer", "clauses": [self.clause], "expected": "low"}
        monkeypatch.setattr(run, "load_cases", lambda: [case])
        model.json[DraftReview] = lambda messages: DraftReview(findings=[finding(self.clause[:40])])
        summary, rows = run.run_cases()
        assert summary == {"right_now": {"right": 0, "of": 1}}
        assert run.item_results(cases=rows)["Reported mistakes now right"] == {"a": False}
        [(_, [system, user])] = model.asked
        assert "the tenant" in system["content"] and self.clause in user["content"]

    def test_none_reported_yet(self, monkeypatch):
        monkeypatch.setattr(run, "load_cases", list)
        assert run.run_cases() == (None, [])


def test_every_test_has_its_own_name():
    """Two tests with one name would hide each other in the accepted scores."""
    labels = [{**label, "correct": True} for label in [*run.load_labels(), *run.load_linked_labels()]]
    counted = run.item_results(reviews=labels)
    assert sum(len(found) for found in counted.values()) == len(labels)
    assert set(counted) == set(ALL)


def test_each_published_run_is_remembered():
    reviews = {key: {"right": 1, "of": 2} for key in ("risky_found", "fair_not_flagged", "linked_found")}
    first = {"date": "2027-01-01", "model": "m", "pipelines": [], "reviews": reviews}
    once = run.with_history(first, None)
    twice = run.with_history({**first, "date": "2027-02-01"}, once)
    assert [entry["date"] for entry in twice["history"]] == ["2027-01-01", "2027-02-01"]
