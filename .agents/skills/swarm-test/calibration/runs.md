# Swarm runs in numbers

One row per run, newest last, so versions of the skill can be compared. After a run:

```bash
python3 $SK/metrics.py <home> --extra extra.json --spotcheck spotcheck.json          # everything, as JSON
python3 $SK/metrics.py <home> --extra extra.json --spotcheck spotcheck.json --row    # the row below
```

## What the numbers mean

| Number | How it is computed |
|---|---|
| Root causes | verified clusters, minus the ones that turned out to be another cluster's cause (`extra.json`, `duplicate_clusters`) |
| per tester hour | root causes / time testers and critics were working, summed over all of them |
| per M tokens | root causes / million weighted tokens of all roles: input + output + cache writes + 0.1 × cache reads |
| Precision | verified raw findings / raw findings a reviewer judged. Near 100 % means testers hold back doubts |
| Duplicates | 1 − root causes / verified raw findings |
| H/M/L, kinds | root causes by severity and by the reviewer's `kind` (`extra.json` labels old runs) |
| Findings per task | verified raw findings per planned, exploratory and critic task (number of tasks) |
| Coverage | combinations of page × phone/tablet/desktop × light/dark × DE/EN with at least one screenshot, read from the file names; a lower bound, as badly named pictures do not count |
| Opened | screenshots an agent opened / screenshots it took. A picture nobody opened proves nothing |
| Spot check | flaws the run reported / all flaws a second pair of eyes sees on 60 random screenshots: a third per width, picked with a fixed seed, judged **before** reading the run's findings. `spotcheck.json` says for each flaw whether it was reported and whether a tester had opened the picture. The only number that shows misses |
| Recall | planted bugs found (`score.py --json`), only for a run on the seeded checkout |
| Minutes | wall-clock per phase: planner/tester/critic/reviewer = whole run. Phases overlap |

Few runs and a changing product: read a difference below a third as noise. Compare runs of the same scope only.

## Runs

| Run | Skill | Scope | Root causes | per tester hour | per M tokens | Precision | Duplicates | H/M/L | Kinds | Findings per task | Coverage | Opened | Spot check | Recall | Minutes | M tokens |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| a, 2026-12-22 | v3.2 | 10 features, 32 of 62 tester tasks (30 cancelled, most of the visual ones among them) | 37 | 5.2 | 1.27 | 98 % | 18 % | 2/8/27 | function 12, layout 12, consistency 4, wording 5, a11y 2, performance 1, wrong-figure 1 | planned 0.5 (20), exploratory 2.7 (12) | 131/240 | 40 % | 9/32 | - | 13/138/-/27 = 174 | 29.0 |

## What changed between versions, and why

- **v4** (after run a): 17 of the 23 flaws missed in the spot check were on pictures a tester had opened, and exploratory tasks found
  five times as much as planned ones. So: half the tasks exploratory, a written judgement per opened picture, "weak spots" become findings, a
  design critic that compares pages side by side. Also: reviewers queued once instead of four times, the same cause under two features
  caught at import, short temp folders (Chrome refuses long socket paths), workers adjustable while running, load limit, seeds as text edits.
- **v3.2**: visual, design-system and UX checks in the prompts, Antigravity CLI.
- **v3** (after two runs with 121 raw findings, 79 root causes): features run through the phases independently, a planner with an imported
  plan is done whatever its CLI does next, twins become a comment, check classes in `caught_by`, delta and regression runs.
- **v2** (after one run with 85 tasks, 375 issues filed directly, 42 duplicates): rate limits do not count as attempts, `failed` is its own
  outcome, leases need a dead owner, nothing reaches GitHub unverified.
