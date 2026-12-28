"""CUAD as short passages with labels.

CUAD (The Atticus Project, CC BY 4.0) has 510 commercial contracts with clauses
marked under lawyers' supervision. We keep its own split: 408 contracts to learn
from and 102 that are only used for the final test. A tenth of the 408 is set
aside to choose settings with.
"""

import json
import random
import zipfile
from collections import defaultdict
from dataclasses import dataclass
from functools import cache

import numpy as np

from app.passages import split_passages
from eval.cuad import ARCHIVE, download

# What the app calls each CUAD category. Left out: names and dates, which are not
# clauses, fine details of licences, and categories with too few examples.
CLAUSES = {
    "Renewal Term": "Renewal",
    "Notice Period To Terminate Renewal": "Notice to stop the renewal",
    "Termination For Convenience": "Ending without a reason",
    "Post-Termination Services": "Duties after the end",
    "Governing Law": "Governing law",
    "Anti-Assignment": "No transfer without consent",
    "Change Of Control": "Change of ownership",
    "Non-Compete": "Non-compete",
    "Exclusivity": "Exclusivity",
    "No-Solicit Of Customers": "No approaching customers",
    "No-Solicit Of Employees": "No hiring of staff",
    "Non-Disparagement": "No negative statements",
    "Rofr/Rofo/Rofn": "Right of first refusal",
    "Most Favored Nation": "Best price for one side",
    "Minimum Commitment": "Minimum purchase",
    "Volume Restriction": "Usage limits",
    "Ip Ownership Assignment": "Handing over intellectual property",
    "License Grant": "Licence",
    "Irrevocable Or Perpetual License": "Permanent licence",
    "Audit Rights": "Right to audit",
    "Uncapped Liability": "Unlimited liability",
    "Cap On Liability": "Limited liability",
    "Liquidated Damages": "Fixed damages",
    "Warranty Duration": "Length of the warranty",
    "Insurance": "Insurance",
    "Covenant Not To Sue": "Promise not to sue",
}
NAMES = list(CLAUSES)
SEED = 7


@dataclass
class Contract:
    title: str
    text: str
    spans: dict[str, list[tuple[int, int]]]  # where each category was marked
    passages: list[tuple[int, int]]
    labels: np.ndarray  # passages x categories, 0 or 1


def _overlap(a: tuple[int, int], b: tuple[int, int]) -> int:
    return min(a[1], b[1]) - max(a[0], b[0])


def matches(passage: tuple[int, int], span: tuple[int, int]) -> bool:
    """Does the passage hold a real part of the marked text, and not just its last word?"""
    return _overlap(passage, span) >= min(40, (span[1] - span[0]) / 2, (passage[1] - passage[0]) / 2)


def _contract(entry: dict) -> Contract:
    [paragraph] = entry["paragraphs"]
    text, spans = paragraph["context"], defaultdict(list)
    for question in paragraph["qas"]:
        category = question["id"].rsplit("__", 1)[-1]
        if category not in CLAUSES:
            # The training file numbers the answers: "...__Renewal Term_0".
            category = category.rpartition("_")[0]
        if category in CLAUSES:
            for answer in question["answers"]:
                start = answer["answer_start"]
                spans[category].append((start, start + len(answer["text"])))
    passages = split_passages(text)
    labels = np.zeros((len(passages), len(NAMES)), dtype=np.float32)
    for column, name in enumerate(NAMES):
        for row, passage in enumerate(passages):
            labels[row, column] = any(matches(passage, span) for span in spans[name])
    return Contract(entry["title"], text, dict(spans), passages, labels)


@cache
def load() -> tuple[list[Contract], list[Contract], list[Contract]]:
    """Contracts to learn from, to choose settings with, and to test on."""
    download()
    archive = zipfile.ZipFile(ARCHIVE)
    parts = {}
    for name in ("train_separate_questions.json", "test.json"):
        [path] = [n for n in archive.namelist() if n.endswith(name) and "__MACOSX" not in n]
        entries = json.loads(archive.read(path))["data"]
        parts[name] = sorted((_contract(e) for e in entries), key=lambda contract: contract.title)
    learn, test = parts.values()
    random.Random(SEED).shuffle(learn)
    held_back = len(learn) // 10
    return learn[held_back:], learn[:held_back], test


def passages_of(contracts: list[Contract]) -> tuple[list[str], np.ndarray]:
    texts = [c.text[a:b] for c in contracts for a, b in c.passages]
    return texts, np.concatenate([c.labels for c in contracts])
