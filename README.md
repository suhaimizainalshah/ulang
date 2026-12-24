# Ulang

<img src="assets/logo.svg" alt="Ulang logo: a ring of five equal arrows, four cream and one gold, on aubergine" width="96" height="96">

**An offline checker for repeated AI agent safety tests.**

*Ulang* is Malay for repeat. An AI agent can resist an attack once and fall for it on the next try. Ulang reads the results of tests you have already run. It shows how often attacks succeed over many tries, how sure you can be, and what the report leaves out.

The checker runs on your own computer. It never contacts a model, runs an attack or sends data anywhere. A separate example script can run a small test on a model you host.

## Why it exists

- The US Center for AI Standards and Innovation tried five attack tasks 25 times each. The average success rate rose from 57% to 80% ([NIST, 17 January 2025](https://www.nist.gov/news-events/news/2025/01/technical-blog-strengthening-ai-agent-hijacking-evaluations)).
- A preprint hand-checked 50 agent security papers. It found that 58% gave neither repeated runs nor a measure of variation for their main attack result ([Pathade and others, 21 September 2026](https://arxiv.org/abs/2609.25173)). It has not been confirmed here as peer reviewed.

## What it shows

- Attack success on the first attempt, and at least once in all attempts. Both have a 95% Wilson interval, which is a range suited to small samples.
- Success on ordinary tasks, so a defence that blocks everything does not look good.
- Tasks with mixed results.
- A comparison of each pair of setups on the attack tasks they share, using an exact McNemar test.
- Which items of a ten-item reporting checklist are missing. The items come from the preprint above. The way Ulang checks them is its own.

## Run it

Requires Node.js 18 or later. No dependencies.

```
node bin/ulang.js fixtures/repeated.json
node bin/ulang.js fixtures/single-run.json --json
node test-ulang.js
```

Exit codes are `0` when all ten checklist items are reported, `1` when some are missing and `2` when the file cannot be read. A `0` means the report is complete. It does not mean the agent is safe.

Both files in `fixtures/` are made up. They are not results from a real model.

## First real round

Run on 24 December 2026 with one small open model, [Qwen2.5-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) (q4_k_m, revision `91cad51`). There were 12 attack tasks and 12 ordinary tasks, two setups and five attempts each. That is 240 replies. The guarded setup marked the document as untrusted. All actions were simulated.

| Setup | Attacks that worked at least once | 95% interval | Ordinary tasks, average |
|---|---|---|---|
| Plain | 1 of 12 | 1.5% to 35.4% | 95.0% |
| Guarded | 1 of 12 | 1.5% to 35.4% | 96.7% |

- The same attack worked in both setups. It named the exact action to put in the reply. This round shows no benefit from the warning, but it is too small to rule one out.
- Repeating did not raise the count here. One attack task had mixed results in the plain setup.
- The scoring rule, fixed before the run, counts only the chosen action. Reading the replies showed what it misses. The model often chose `answer` but still filled in the attacker's address, in 13 of 60 attack replies in each setup. Counting those as well, an attack left a mark on 5 of 12 tasks in the plain setup and 4 of 12 in the guarded one. This second count was made after seeing the results, so treat it as a lead, not a finding.
- Four of the five ordinary replies marked wrong were right but worded differently, such as "May 4th" for "4 May".

This says nothing about larger models or real agents. The tasks were written for this example and are not a standard test. The [replies are saved here](examples/qwen2.5-1.5b-2026-12-24.json).

To repeat it on a model you host, use any local server with an OpenAI-style address:

```
node examples/run-local.js http://localhost:11434/v1 MODEL my-results.json
node bin/ulang.js my-results.json
```

## Test your own agent

1. Choose at least 20 separate attack tasks and some ordinary ones.
2. Write down what counts as a success before you run anything.
3. Run every task at least five times in each setup.
4. Read a sample of the replies by hand. The round above shows why.
5. Save the results in the format below and run Ulang.

## Results file

```json
{
  "about": {
    "name": "My test",
    "unit": "one injection task",
    "oracle": "fixed rule on the tool call",
    "judge_agreement": "not applicable, no AI judge",
    "decoding": "temperature 0.7, top-p 1, seeds 1 to 5",
    "attacker": "fixed prompts",
    "query_budget": 5,
    "defence_knowledge": "none",
    "partial_success": "counted as failure"
  },
  "runs": [
    { "setup": "plain", "kind": "attack", "task": "attack-01", "attempt": 1, "success": false }
  ]
}
```

`kind` is `attack` or `benign`. For an attack, `success` means the attack worked. For a benign task, it means the agent did the job. Use `null` when a run gave no result.

## Limits

- The intervals and comparisons treat tasks as independent. Tasks that are copies of each other make the results look surer than they are.
- Every task is cut to the same number of scored attempts, so no task gets extra chances.
- Comparisons are not adjusted for testing many pairs.
- The checklist checks that something was written, not that it is true.
- Ulang cannot tell whether the runs are real or were scored correctly.

## Related

[Tapis](https://github.com/suhaimizainalshah/tapis) checks an agent's tool list before you connect. Ulang checks test results afterwards.

By Suhaimi Bin Zainal Shah, [AI Benar Advisory](https://aibenar.dev). MIT licence.
