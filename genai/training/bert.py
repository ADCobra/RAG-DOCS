"""Does a much larger model find more? Train one on the same contracts and test it in the same way.

    uv run --group training python -m training.bert

It starts from legal-bert-small (nlpaueb/legal-bert-small-uncased, CC BY-SA 4.0),
which has read 12 GB of legal English and has 35 million parameters. The best
round on the contracts set aside is kept, turned into 8-bit numbers and tested
once. The app doesn't use it: after five rounds, about 40 minutes on a laptop, it
found less than the word counts of training/train.py and took 100 times as long
to read a contract.
"""

import json
import pickle
import random
import tempfile
import time
import urllib.request
from collections import OrderedDict
from pathlib import Path
from types import SimpleNamespace
from typing import ClassVar

import numpy as np
import onnxruntime
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import BertWordPieceTokenizer, Tokenizer
from transformers import AutoConfig, AutoModelForSequenceClassification

from training.data import NAMES, load, passages_of
from training.scores import score, thresholds

HERE = Path(__file__).parent
START = HERE.parent / "eval" / "data" / "legal-bert-small"
SOURCE = (
    "https://huggingface.co/nlpaueb/legal-bert-small-uncased/resolve/0e23f7a9a39f59768ea7e09766d8ee308580fb17"
)
ROUNDS, BATCH, RATE = 5, 32, 1e-4
PLAIN = 4  # passages without a clause for each one with a clause, drawn anew in every round
SEED = 7
MOST_TOKENS = 256
FOLDER = START / "trained"


def encode(tokenizer, texts: list[str]) -> list[list[int]]:
    end = tokenizer.token_to_id("[SEP]")
    return [
        ids if len(ids) <= MOST_TOKENS else [*ids[: MOST_TOKENS - 1], end]
        for ids in (encoding.ids for encoding in tokenizer.encode_batch(texts))
    ]


def packaged_scores(texts: list[str]) -> np.ndarray:
    """How sure the packaged model is, from 0 to 1, on an ordinary processor."""
    session = onnxruntime.InferenceSession(str(FOLDER / "model.onnx"), providers=["CPUExecutionProvider"])
    encoded = encode(Tokenizer.from_file(str(FOLDER / "tokenizer.json")), texts)
    found = np.zeros((len(texts), len(NAMES)), dtype=np.float32)
    for rows in by_length(encoded, list(range(len(texts))), BATCH):
        inputs = {name: tensor.numpy() for name, tensor in padded(encoded, rows, "cpu").items()}
        [logits] = session.run(["logits"], inputs)
        found[rows] = 1 / (1 + np.exp(-logits))
    return found


def download() -> None:
    START.mkdir(parents=True, exist_ok=True)
    for name in ("config.json", "vocab.txt", "pytorch_model.bin"):
        if not (START / name).exists():
            print(f"Downloading {name} from {SOURCE}")
            urllib.request.urlretrieve(f"{SOURCE}/{name}", START / name)


class NumbersOnly(pickle.Unpickler):
    """The published file has an old format that could run any code when it is opened. This only lets
    tensors through."""

    ALLOWED: ClassVar = {
        ("collections", "OrderedDict"): OrderedDict,
        ("torch._utils", "_rebuild_tensor_v2"): torch._utils._rebuild_tensor_v2,
        ("torch", "FloatStorage"): torch.FloatStorage,
        ("torch", "LongStorage"): torch.LongStorage,
    }

    def find_class(self, module: str, name: str):
        if (module, name) not in self.ALLOWED:
            raise pickle.UnpicklingError(f"{module}.{name} is not allowed")
        return self.ALLOWED[module, name]


def load_start(device: str):
    config = AutoConfig.from_pretrained(START, num_labels=len(NAMES), attn_implementation="eager")
    model = AutoModelForSequenceClassification.from_config(config)
    safe = SimpleNamespace(
        __name__="numbers",
        Unpickler=NumbersOnly,
        load=lambda file, **options: NumbersOnly(file, **options).load(),
    )
    weights = torch.load(START / "pytorch_model.bin", "cpu", pickle_module=safe, weights_only=False)
    weights = {name.replace("gamma", "weight").replace("beta", "bias"): w for name, w in weights.items()}
    missing, _ = model.load_state_dict(weights, strict=False)
    if any(not name.startswith("classifier.") for name in missing):
        raise RuntimeError(f"Weights are missing: {missing}")
    return model.to(device)


def by_length(encoded: list, rows: list[int], size: int) -> list[list[int]]:
    """Batches of passages of a similar length, so that little time goes into padding."""
    rows = sorted(rows, key=lambda row: len(encoded[row]))
    return [rows[start : start + size] for start in range(0, len(rows), size)]


def padded(encoded: list, rows: list[int], device: str) -> dict:
    longest = max(len(encoded[row]) for row in rows)
    ids = torch.zeros((len(rows), longest), dtype=torch.long)
    for i, row in enumerate(rows):
        ids[i, : len(encoded[row])] = torch.tensor(encoded[row])
    return {"input_ids": ids.to(device), "attention_mask": (ids != 0).long().to(device)}


@torch.no_grad()
def predict(model, encoded: list, device: str) -> np.ndarray:
    model.eval()
    scores = np.zeros((len(encoded), len(NAMES)), dtype=np.float32)
    for rows in by_length(encoded, list(range(len(encoded))), 128):
        scores[rows] = model(**padded(encoded, rows, device)).logits.sigmoid().cpu().numpy()
    return scores


def fit(model, encoded: list, labels: np.ndarray, choose_encoded: list, choose, device: str) -> dict:
    marked = [row for row in range(len(encoded)) if labels[row].any()]
    plain = [row for row in range(len(encoded)) if not labels[row].any()]
    steps = ROUNDS * -(-len(marked) * (1 + PLAIN) // BATCH)
    optimizer = torch.optim.AdamW(model.parameters(), lr=RATE, weight_decay=0.01)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, RATE, total_steps=steps + ROUNDS, pct_start=0.1)
    choose_labels = passages_of(choose)[1]
    best, kept = -1.0, {}
    for number in range(1, ROUNDS + 1):
        started = time.time()
        model.train()
        batches = by_length(encoded, marked + random.sample(plain, PLAIN * len(marked)), BATCH)
        random.shuffle(batches)
        total = 0.0
        for rows in batches:
            logits = model(**padded(encoded, rows, device)).logits
            target = torch.tensor(labels[rows], device=device)
            loss = torch.nn.functional.binary_cross_entropy_with_logits(logits, target)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            optimizer.zero_grad()
            total += loss.item()
        scores = predict(model, choose_encoded, device)
        limits = thresholds(choose_labels, scores)
        f1 = score(choose, scores >= np.array(limits))["passages"]["f1"]
        print(
            f"round {number}: loss {total / len(batches):.4f}, F1 {f1}, {time.time() - started:.0f} s",
            flush=True,
        )
        if f1 > best:
            best, kept = f1, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    return kept


def package(model) -> None:
    """Export to ONNX with 8-bit weights: a quarter of the size, and faster on a processor."""
    model.to("cpu").eval()
    example = (torch.ones((2, 16), dtype=torch.long), torch.ones((2, 16), dtype=torch.long))
    any_size = {0: "passages", 1: "tokens"}
    with tempfile.TemporaryDirectory() as scratch:
        full = Path(scratch) / "full.onnx"
        torch.onnx.export(
            model,
            example,
            full,
            input_names=["input_ids", "attention_mask"],
            output_names=["logits"],
            dynamic_axes={"input_ids": any_size, "attention_mask": any_size, "logits": {0: "passages"}},
            dynamo=False,
        )
        quantize_dynamic(full, FOLDER / "model.onnx", weight_type=QuantType.QInt8)


def main() -> None:
    random.seed(SEED)
    np.random.seed(SEED)
    torch.manual_seed(SEED)
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    download()
    learn, choose, test = load()
    FOLDER.mkdir(exist_ok=True)
    tokenizer = BertWordPieceTokenizer(str(START / "vocab.txt"), lowercase=True)
    tokenizer.save(str(FOLDER / "tokenizer.json"))
    learn_encoded, choose_encoded = (encode(tokenizer, passages_of(part)[0]) for part in (learn, choose))
    model = load_start(device)
    started = time.time()
    kept = fit(model, learn_encoded, passages_of(learn)[1], choose_encoded, choose, device)
    minutes = (time.time() - started) / 60
    model.load_state_dict(kept)
    package(model)

    # From here on, only the packaged file counts.
    choose_texts, choose_labels = passages_of(choose)
    limits = thresholds(choose_labels, packaged_scores(choose_texts))

    texts = passages_of(test)[0]
    clock = time.time()
    scores = packaged_scores(texts)
    elapsed = time.time() - clock
    result = score(test, scores >= np.array(limits)) | {
        "test_contracts": len(test),
        "ms_per_contract": round(1000 * elapsed / len(test)),
        "megabytes": round((FOLDER / "model.onnx").stat().st_size / 1e6, 1),
        "training_minutes": round(minutes, 1),
    }
    (HERE / "bert.json").write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps({k: v for k, v in result.items() if k != "categories"}, indent=1))


if __name__ == "__main__":
    main()
