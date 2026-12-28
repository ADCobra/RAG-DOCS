"""Our own small model. It finds 26 kinds of clause that lawyers look for, without any AI provider.

It was trained by training/train.py on word counts: every word, and every pair of
words, has a weight for each kind of clause. That needs nothing but NumPy, so it
costs nothing per contract and no text leaves the server. It knows what a clause
is about, not whether it is good or bad for you.
"""

import json
import re
from collections import Counter
from functools import cache
from itertools import pairwise
from pathlib import Path

import numpy as np

FOLDER = Path(__file__).parent / "clause_model"
_WORD = re.compile(r"\b\w\w+\b")


class ClauseModel:
    def __init__(self):
        self.categories = json.loads((FOLDER / "model.json").read_text())["categories"]
        terms = (FOLDER / "terms.txt").read_text(encoding="utf-8").splitlines()
        self.rows = {term: row for row, term in enumerate(terms)}
        with np.load(FOLDER / "weights.npz") as saved:
            self.rarity, self.weights, self.start = saved["rarity"], saved["weights"], saved["start"]

    def scores(self, texts: list[str]) -> np.ndarray:
        """For each text and each kind of clause. The higher, the surer. Compare it with the threshold."""
        return np.array([self._score(text) for text in texts]).reshape(len(texts), len(self.categories))

    def _score(self, text: str) -> np.ndarray:
        words = _WORD.findall(text.lower())
        pairs = (f"{a} {b}" for a, b in pairwise(words))
        counts = Counter(row for term in (*words, *pairs) if (row := self.rows.get(term)) is not None)
        if not counts:
            return self.start
        rows = np.fromiter(counts.keys(), dtype=np.int64)
        values = (1 + np.log(np.fromiter(counts.values(), dtype=np.float32))) * self.rarity[rows]
        return values / np.linalg.norm(values) @ self.weights[rows].astype(np.float32) + self.start


@cache
def clause_model() -> ClauseModel:
    return ClauseModel()
