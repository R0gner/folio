# Savings Plans

"Savings plans" / "Sparpläne" (`/plans`, section "Analysis") shows what the PP investment plans book per month, when each one books next and what it has booked so far; a plan opens as a page of its own (`/plans/{name}`). Both are visible in read-only and demo mode. Editing happens in the mask `/data/plans`, reached through ⋯. PP plans have no id: a plan is addressed by its unique name (`/plans/{name}`, `/data/plans/edit/{name}`), so a plan named `new` still opens; `/data/plans/new` creates one.

## Sub-features

- `plans-list` lists plans by name with security (or type), the interval on a line of its own, and amount. Each row's accessible name includes the name, subtitle and formatted amount shown in the row, so speech input can activate a row by any visible text. From 1024 px the list sits left and the editor right; below that, one pane at a time.
- `plan-edit` edits name, type (only when creating: security, deposit, removal, interest), security, depot, cash account ("No account" makes a security plan a delivery plan), first execution, interval (1–12 months or 1–52 weeks), amount, fees (security plans only, because PP core books cash plans without them; taxes are booked for every type), taxes, "book automatically" (PP's auto-generate flag: Folio books due executions itself shortly after start and then hourly, like PP does on open; source `savings-plan-auto` in the activity log, with a backup before each write; not in read-only mode) and note. The security is picked from the file or searched online (`security-field` in [data maintenance](data-maintenance.md)). The header shows next and last execution and the number of bookings. Delete keeps the bookings already made. Ops: `plan.create|update|delete`; read: `GET /api/v1/files/{id}/plans`.
- `plans-overview` one figure per kind of plan that has an active one (`Purchases per month`, `Deposits per month`, `Withdrawals per month`, `Interest per month`; not added up, because a deposit usually pays for a purchase), then the plans by next booking. A plan whose booking is today or up to one interval ago carries `Due`. Plans overdue by more than one interval stand below under `Dormant savings plans` and do not count into the figures. The top bar's depot/account and category filter applies; there is no timeframe, because the figures are about now. API: `GET /api/v1/files/{id}/plans/overview`, MCP `folio_list_plans` with `overview: true`.
- `plan-detail` `/plans/{name}`: amount and amount per month, booked so far, next and last booking, then every booking of the plan (`GET /transactions?plan={name}`; a row opens the booking sheet) and the details. `To security` opens the security. Always the whole plan, whatever filter is set.
- `plan-actions` ⋯ on the list: `Manage savings plans`, `New savings plan`; on a plan: `Edit savings plan`, `New savings plan`. Missing without write access.
- `plans-tile` dashboard tile `Savings plans`: amounts per month and the next 3, 5 or 10 bookings; a row opens the plan.
- `plan-execute` (`Book due` / `Fällige buchen`) books every execution due up to today (`plan.execute`) and reports how many bookings it created. It is disabled when nothing is due or the form has unsaved changes.

## How to get to it (user POV)

- Sidebar: `Analysis` / `Analyse` → `Savings plans` / `Sparpläne`; a row opens the plan.
- Mask: ⋯ → `Manage savings plans` / `Sparpläne verwalten`, or `Edit savings plan` / `Sparplan bearbeiten` on a plan.
- Deep links: `/plans/{name}`, `/data/plans/edit/{name}` (URL-encoded) and `/data/plans/new`.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **Overview.** With `--scenario plans` create two `DEPOSIT` plans, one starting next week, one starting three days ago every 2 weeks. `/plans` shows `Deposits per month` with both, the second one marked `Due`; the preset's plans stand under `Dormant savings plans`. Compare the figures with `GET /plans/overview`.
- **Detail.** Click `Monthly World ETF`: 24 bookings, `Booked so far` €6,000.00 (as generated); a booking opens its sheet; Back returns to the list.
- **New.** Open `/data/plans --viewport 1440x900`, press `New savings plan`, enter a name, pick a security, enter `Amount` `100` and `First execution` three months ago, then press `Create`. The URL becomes `/data/plans/edit/{name}`; `GET /plans` lists the plan.
- **List accessibility.** Open `/data/plans --scenario plans` and run the route smoke (`--only /data/plans`): no axe `label-content-name-mismatch`; a plan row's accessible name contains its name, interval and amount (e.g. `EUR 100.00`).
- **Book due.** Press `Book due`. A notice reports the created bookings, `transactionCount` in `GET /plans` matches, and the button turns disabled.
- **Validation.** A duplicate name shows an error under Name; interval `13` months or an empty amount blocks Save.
- **Read-only.** With `FOLIO_READ_ONLY=true` `/plans` and `/plans/{name}` show everything but have no ⋯ entries. A deep link to the mask shows the read-only notice and no Save or Book due.

## Gotchas

- The `plans` preset ends on 2025-12-31, so later most of its plans are `DORMANT` (more than one interval overdue) and do not count into the monthly totals. Book a plan's due executions, or create one that starts today, to see it active.
- A cash plan that carries fees anyway (written by an older Folio or another tool), or a new one whose type was changed after fees were typed, shows a warning with the amount and `Remove fees`; everything else can be edited. The API refuses new ones (`422 plan-fees-unsupported`).
- Renaming changes the URL, because the name is the plan's address. Pages of the old name that are still in the tab's history lead to the renamed plan, those of a deleted plan to the list (`useMovedPlans`, per tab and file). A name nobody renamed in this tab still says `Savings plan not found`.
- `autoGenerate` plans are booked by `PlanAutoBookingService` (backend): one `plan.execute` changeset per due plan, nothing written when nothing is due; a plan that fails (e.g. no price yet) is retried next hour.
- A plan whose security is inactive (retired) still books, manually and automatically, without a warning. This is intended: PP does the same (#531, closed as not planned). Do not report it as a bug.
