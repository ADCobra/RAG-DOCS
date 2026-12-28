"""Train our own small model to find the clauses that lawyers mark, and package it for the app.

    uv run --group training python -m training.train

It counts words and pairs of words, and learns a weight for each one and each of
26 kinds of clause (a linear support vector machine). The thresholds are chosen
on contracts set aside, and the packaged file is tested on contracts it has never
seen. training/bert.py tries a much larger model on the same contracts.
"""

import json
import time
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.multiclass import OneVsRestClassifier
from sklearn.svm import LinearSVC

from app.clause_model import FOLDER, ClauseModel
from training.data import CLAUSES, NAMES, load, passages_of
from training.scores import score, thresholds

RESULT = Path(__file__).parent / "model.json"


def package(words: TfidfVectorizer, model: OneVsRestClassifier) -> None:
    FOLDER.mkdir(exist_ok=True)
    (FOLDER / "terms.txt").write_text("\n".join(words.get_feature_names_out()) + "\n", encoding="utf-8")
    np.savez_compressed(
        FOLDER / "weights.npz",
        rarity=words.idf_.astype(np.float32),
        weights=np.vstack([part.coef_[0] for part in model.estimators_]).T.astype(np.float16),
        start=np.array([part.intercept_[0] for part in model.estimators_], dtype=np.float32),
    )


def main() -> None:
    learn, choose, test = load()
    texts, labels = passages_of(learn)
    started = time.time()
    words = TfidfVectorizer(ngram_range=(1, 2), min_df=3, sublinear_tf=True, max_features=200_000)
    model = OneVsRestClassifier(LinearSVC(C=0.5))
    model.fit(words.fit_transform(texts), labels)
    minutes = (time.time() - started) / 60
    package(words, model)

    # From here on, only the packaged files count, because those are what the app runs.
    about = {"categories": [{"name": n, "label": CLAUSES[n], "threshold": 0.0} for n in NAMES]}
    (FOLDER / "model.json").write_text(json.dumps(about))
    packaged = ClauseModel()
    choose_texts, choose_labels = passages_of(choose)
    chosen = packaged.scores(choose_texts)
    if not np.allclose(chosen, model.decision_function(words.transform(choose_texts)), atol=0.01):
        raise RuntimeError("The packaged model gives other scores than the trained one.")
    limits = [round(limit, 4) for limit in thresholds(choose_labels, chosen)]
    for category, limit in zip(about["categories"], limits, strict=True):
        category["threshold"] = limit
    (FOLDER / "model.json").write_text(json.dumps(about, indent=1) + "\n")

    texts = passages_of(test)[0]
    clock = time.time()
    scores = packaged.scores(texts)
    elapsed = time.time() - clock
    result = score(test, scores >= np.array(limits)) | {
        "test_contracts": len(test),
        "ms_per_contract": round(1000 * elapsed / len(test), 1),
        "megabytes": round(sum(file.stat().st_size for file in FOLDER.iterdir()) / 1e6, 1),
        "training_minutes": round(minutes, 1),
    }
    RESULT.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps({k: v for k, v in result.items() if k != "categories"}, indent=1))


if __name__ == "__main__":
    main()
