"""Choose thresholds on the contracts set aside, and score the test contracts."""

import numpy as np

from training.data import NAMES, Contract

ENOUGH = 15  # examples needed for a threshold of its own


def best_threshold(truth: np.ndarray, scores: np.ndarray) -> float:
    """The one with the highest F1."""
    order = np.argsort(-scores)
    right = np.cumsum(truth[order])
    f1 = 2 * right / (np.arange(1, len(order) + 1) + truth.sum())
    return float(scores[order[int(np.argmax(f1))]])


def thresholds(truth: np.ndarray, scores: np.ndarray) -> list[float]:
    shared = best_threshold(truth.ravel(), scores.ravel())
    return [
        best_threshold(truth[:, i], scores[:, i]) if truth[:, i].sum() >= ENOUGH else shared
        for i in range(len(NAMES))
    ]


def _ratios(right: int, flagged: int, real: int) -> dict:
    return {
        "right": right,
        "flagged": flagged,
        "real": real,
        "precision": round(right / flagged, 3) if flagged else None,
        "recall": round(right / real, 3) if real else None,
        "f1": round(2 * right / (flagged + real), 3) if flagged + real else None,
    }


def score(contracts: list[Contract], predicted: np.ndarray) -> dict:
    """`passages`: every passage and category. `contracts`: is this kind of clause in this contract, and is
    one of the passages pointed at really part of it?"""
    truth = np.concatenate([c.labels for c in contracts]).astype(bool)
    found = {"right": np.zeros(len(NAMES), int), "flagged": np.zeros(len(NAMES), int)}
    real, row = np.zeros(len(NAMES), int), 0
    for contract in contracts:
        part = slice(row, row + len(contract.passages))
        row = part.stop
        found["right"] += (predicted[part] & truth[part]).any(axis=0)
        found["flagged"] += predicted[part].any(axis=0)
        real += truth[part].any(axis=0)
    by_name = {
        name: _ratios(int(found["right"][i]), int(found["flagged"][i]), int(real[i]))
        for i, name in enumerate(NAMES)
    }
    return {
        "passages": _ratios(int((predicted & truth).sum()), int(predicted.sum()), int(truth.sum())),
        "contracts": _ratios(int(found["right"].sum()), int(found["flagged"].sum()), int(real.sum())),
        "categories": by_name,
    }
