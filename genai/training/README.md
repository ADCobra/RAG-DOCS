# Our own clause model

It finds 26 kinds of clause, such as an automatic renewal or a non-compete, without an AI provider. "Is this normal?" in a review uses it. It says what a passage is about, not whether that is good or bad.

It learns from [CUAD](https://www.atticusprojectai.org/cuad), 510 contracts whose clauses were marked under lawyers' supervision. We keep CUAD's own split: 408 contracts to learn from (a tenth of them only for choosing settings) and 102 for the final test.

Two models were trained on them:

| On the 102 test contracts | Clauses found | Right when it says so | F1 | Size | Time per contract |
| --- | --- | --- | --- | --- | --- |
| `train.py`: counts of words and word pairs, linear classifier | 78.0% | 86.5% | 0.820 | 4.4 MB | 8 ms |
| `bert.py`: [legal-bert-small](https://huggingface.co/nlpaueb/legal-bert-small-uncased), 35 million parameters, 5 rounds | 76.1% | 76.9% | 0.765 | 35.4 MB | 801 ms |

The app uses the first one. The larger model learned nothing about three rare kinds of clause, and its score on the contracts set aside was still rising in the last round (0.605, then 0.633), so more rounds may bring it closer. Even then, 801 ms on a laptop would be many seconds on a small free server.

```bash
cd genai
uv sync --group training
uv run python -m training.train      # half a minute. Makes the files in app/clause_model/
uv run python -m training.bert       # optional: 40 minutes, downloads about 160 MB once
uv run python -m training.norms      # what is usual in the 510 contracts
uv run python -m training.show       # copy the results to the /insights page
```

`model.json` and `bert.json` hold the results for every kind of clause.

- **Contracts** counts a clause as right when the model names a kind that the contract has and one of the passages it points at is really part of it. This is what the app needs, and what the table shows.
- **Passages** counts every marked passage, so a clause that runs over three passages has to be found three times. Here the simple model has an F1 of 0.645 and the larger one 0.584.

It is weak on rare clauses. It found 1 of 7 promises not to make negative statements and none of 3 best-price clauses.

## Licences

CUAD is by The Atticus Project, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). legal-bert-small is by I. Chalkidis and others ("LEGAL-BERT: The Muppets straight out of Law School", 2020), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `bert.py` downloads it, and neither it nor the model trained from it is in this repository.
