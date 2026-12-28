"""Copy the test results of our model, and of the larger one it was compared with, to the website's /insights page.

uv run --no-sync python -m training.show
"""

import json
from pathlib import Path

HERE = Path(__file__).parent
PAGE = HERE.parent.parent / "frontend" / "src" / "data" / "ownModel.json"


def main() -> None:
    ours = json.loads((HERE / "model.json").read_text())
    larger = json.loads((HERE / "bert.json").read_text())
    content = {
        "test_contracts": ours["test_contracts"],
        "models": [
            {"label": label, **{part: result[part] for part in ("contracts", "ms_per_contract", "megabytes")}}
            for label, result in (("Ours: word counts", ours), ("legal-bert-small, trained by us", larger))
        ],
        "clauses": len(ours["categories"]),
    }
    PAGE.write_text(json.dumps(content, indent=2) + "\n")
    print(f"Written to {PAGE}")


if __name__ == "__main__":
    main()
