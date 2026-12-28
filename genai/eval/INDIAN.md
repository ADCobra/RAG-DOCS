# The Indian contract test set

35 job, consulting and rental agreements that Indian ministries, states, public bodies and Startup India publish on their own websites, with 216 labels: 140 clauses that are risky for the person reading and 76 that are fair. It is there to compare Gemini, OpenAI and Claude on the contracts that this app is for.

```bash
cd genai
uv run python -m eval.indian fetch     # download the contracts, once
uv run python -m eval.indian check     # confirm or correct the labels, one by one
uv run python -m eval.indian score --ai google openai anthropic
```

## What to know before trusting a score

- **An AI drafted the labels.** `check` shows each clause in its place and asks a person whether the label is right. Every score says how many labels have been checked. So far that is none, and no lawyer has read them.
- **Claude drafted them, and Claude is one of the three models that are compared.** It may agree with its own judgement more often than the others do. This is another reason to check the labels first.
- **It is 35 contracts, not 50.** About 45 files were collected. The rest were empty forms, dead links or not contracts at all.
- **Many are blank templates,** and most come from the government. Private leases and job offers are rarely published, so the set says less about those.
- **One is read from the other side.** In the standard lease of the Government of India, the owner is the weaker side, so it is read for the owner.
- **No model has been scored yet.** That needs an API key for each.

## How it is scored

The same way as the other reviews: a risky clause counts as found when a finding quotes it and rates it medium or high. A fair clause counts as right unless a finding rates it high.

The contracts belong to the sites that publish them, so they are not in this repository. `indian.json` holds their addresses and quotes of a few words. Sites move their files, so `fetch` may no longer find all of them.
