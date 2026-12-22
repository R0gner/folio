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
| b, 2026-12-22 | v4 | 15 features, delta run (36 tester tasks; 24 planned ones cancelled) | 379 | 46.6 | 9.36 | 99 % | 30 % | 7/73/299 | function 90, layout 93, consistency 92, wording 81, a11y 11, wrong-figure 12 | planned 2.5 (6), exploratory 15.9 (30), critic 20.0 (2) | 208/240 | 27 % | 29/40 (not blind) | - | 12/214/6/33 = 249 (180 without a usage limit's break) | 40.5 |

## What run b taught

| Source | Tasks | Minutes | M tokens | Root causes (H/M/L) | found by nobody else |
|---|---|---|---|---|---|
| Opus, exploratory | 30 | 331 (median 10 per task) | 17.9 | 347 (5/63/279) | 320 |
| DeepSeek, planned | 6 | 153 (median 27 per task) | 12.3 | 15 (2/8/5) | 13 |
| Opus, critic | 2 | 10 | 1.5 | 38 (0/6/32) | 17 |

- **The model made most of the difference, the rest came with v4.** On the same three exploratory tasks with the same prompts Opus found
  21 where DeepSeek found 5 (below): four times as much. From those 7 per task to run b's 15.9 is another factor of 2, from prompts and new
  features together. DeepSeek itself went from 0.5 to 2.5 per planned task (only 6 tasks). Nobody has tried Opus on planned tasks.
- **Planned tasks earn their place only for writes and figures.** They took 31 % of the tester time for 4 % of the causes, but two of
  the seven high ones: shares rounded by saving a note, and a changed quote factor that rescaled one price only.
- **Low findings: a bit more than half are worth a fix.** Of 60 drawn at random one reader would fix 34, called 20 trifles (offsets of a few
  pixels, one word more or less) and 6 matters of taste or a product decision. That is about 170 of 299, give or take 40. Reviewers of
  the same model as the finders rejected 3 of 543 findings, so precision says nothing here.
- **Second check, really blind:** 20 other pictures, judged before reading the findings: 16 of 22 flaws reported (73 %). Missed: a small
  pill beside larger controls, a cut fifth tab, "Gain" over a day's change, an amount in one currency with its monthly sum in
  another, fields without a currency beside one that has it, a focus ring that looks like a second selection.
- **What others found the same night and run b did not:** a CSV file that silently ends at a stray quote (three import tasks, none tried
  one), a day change over two days and a course that vanishes when the market opens (needs real quotes, testers have fixtures
  only), a holding period that is an average and does not say so, option lists that screen readers cannot follow. Several other fixes repaired features merged after the tested commit; no run
  can find those, only a delta run on the newer one.
- **Where the time went:** 3.3 agents at work on average. Finished features waited 29 minutes on average (10 to 62) for their review, because
  all testers had to finish first; the last review ended 26 minutes after the last tester. A usage limit cost 69 minutes. The load limit itself
  held starts back for about 5 minutes; the operator's lower number of workers cost more.
- **Early reports worked:** all 7 high and 25 of the 73 medium causes were fixed on main before the run was over.

## Which model tests

Three exploratory tasks of run a (all pages on a phone, all pages on a tablet, bookings), repeated on the same commit with the same
prompts, in the same containers. New = not found anywhere in run a.

| Model | Minutes | Weighted tokens | Findings | of them new |
|---|---|---|---|---|
| DeepSeek V4.1 Flash (run a) | 14 / 20 / 20 | 0.55 / 1.04 / 1.19 M | 1 / 3 / 1 | - |
| Claude Opus 5.6, medium effort | 8 / 14 / 9 | 0.34 / 0.58 / 0.34 M | 5 / 10 / 6 | 16 |
| Qwen3.8 Max (two of the tasks) | 19 / 13 / - | 0.28 / 0.28 / - M | 0 / 0 / - | 0 |

11 of the 16 new ones were reproduced by hand, all were right, among them a Buy with a fee of -5 stored as fee 0 and an actions
button outside the screen at 768 px. Tokens of different models do not cost the same: the three Opus tasks would be about 7 $ at API prices.

The design critic on the same ready-made pictures of 12 management pages, against the 9 flaws the spot check had seen there:

| Model | Minutes | Weighted tokens | Points | of the 9 flaws |
|---|---|---|---|---|
| DeepSeek V4.1 Flash | 11 | 0.68 M | 7 | 1 |
| Claude Opus 5.6 | 3 | 0.34 M | 41 (a third of them trifles) | 8 |

Every model could read small text and see an unequal gap in a test picture, so the pictures arrive. The cheap model sees less in them
and explains away what it sees ("documented intent"); looking at pages side by side helps it, better eyes help more. Hence
`[roles.explorer]` and `[roles.critic]` on a strong model, planned tasks on the cheap one. One try per task: a direction, not a measurement.

## What changed between versions, and why

- **v5** (after run b): at most one planned task per feature, on the cheap model, the rest exploratory on the strong one; critics always, and first;
  a feature is reviewed as soon as its own testers are finished; `EARLY.md` after every review; high and medium causes are repeated on the newest
  main before they are filed; trifles go together and reviewers reject what no user would notice; no probing of the host's ports; load limit by CPU threads.
- **v4** (after run a): 17 of the 23 flaws missed in the spot check were on pictures a tester had opened, and exploratory tasks found
  five times as much as planned ones. So: half the tasks exploratory, a written judgement per opened picture, "weak spots" become findings, a
  design critic that compares pages side by side, a stronger model for exploratory tasks. Also: reviewers queued once instead of four times, the same cause under two features
  caught at import, short temp folders (Chrome refuses long socket paths), workers adjustable while running, load limit, seeds as text edits.
- **v3.2**: visual, design-system and UX checks in the prompts, Antigravity CLI.
- **v3** (after two runs with 121 raw findings, 79 root causes): features run through the phases independently, a planner with an imported
  plan is done whatever its CLI does next, twins become a comment, check classes in `caught_by`, delta and regression runs.
- **v2** (after one run with 85 tasks, 375 issues filed directly, 42 duplicates): rate limits do not count as attempts, `failed` is its own
  outcome, leases need a dead owner, nothing reaches GitHub unverified.
