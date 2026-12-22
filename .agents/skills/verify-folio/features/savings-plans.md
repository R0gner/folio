# Savings Plans

The "Savings plans" / "Sparpläne" mask (`/data/plans`) lists and edits PP investment plans. No view shows plans elsewhere, so it has its own entry in the "Manage" / "Verwaltung" sidebar section. It is hidden in read-only and demo mode. PP plans have no id: the mask addresses a plan by its unique name (`/data/plans/edit/{name}`), so a plan named `new` still opens; `/data/plans/new` creates one.

## Sub-features

- `plans-list` lists plans by name with security (or type), interval and amount. Each row's accessible name includes the name, subtitle and formatted amount shown in the row, so speech input can activate a row by any visible text. From 1024 px the list sits left and the editor right; below that, one pane at a time.
- `plan-edit` edits name, type (only when creating: security, deposit, removal, interest), security, depot, cash account ("No account" makes a security plan a delivery plan), first execution, interval (1–12 months or 1–52 weeks), amount, fees, taxes, "book automatically" (PP's auto-generate flag: Folio books due executions itself shortly after start and then hourly, like PP does on open; source `savings-plan-auto` in the activity log, with a backup before each write; not in read-only mode) and note. The security is picked from the file or searched online (`security-field` in [data maintenance](data-maintenance.md)). The header shows next and last execution and the number of bookings. Delete keeps the bookings already made. Ops: `plan.create|update|delete`; read: `GET /api/v1/files/{id}/plans`.
- `plans-overview` (API only so far): `GET /api/v1/files/{id}/plans/overview` adds amount per month, amount booked so far and status (`UPCOMING`, `DUE`, `DORMANT`) per plan and the monthly totals per type without dormant plans; `GET /transactions?plan={name}` lists what a plan booked. MCP: `folio_list_plans` with `overview: true`, `folio_list_transactions` with `plan`.
- `plan-execute` (`Book due` / `Fällige buchen`) books every execution due up to today (`plan.execute`) and reports how many bookings it created. It is disabled when nothing is due or the form has unsaved changes.

## How to get to it (user POV)

- Sidebar: `Manage` / `Verwaltung` → `Savings plans` / `Sparpläne`.
- Deep links: `/data/plans/edit/{name}` (URL-encoded) and `/data/plans/new`.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **New.** Open `/data/plans --viewport 1440x900`, press `New savings plan`, enter a name, pick a security, enter `Amount` `100` and `First execution` three months ago, then press `Create`. The URL becomes `/data/plans/edit/{name}`; `GET /plans` lists the plan.
- **List accessibility.** Open `/data/plans --scenario plans` and run the route smoke (`--only /data/plans`): no axe `label-content-name-mismatch`; a plan row's accessible name contains its name, interval and amount (e.g. `EUR 100.00`).
- **Book due.** Press `Book due`. A notice reports the created bookings, `transactionCount` in `GET /plans` matches, and the button turns disabled.
- **Validation.** A duplicate name shows an error under Name; interval `13` months or an empty amount blocks Save.
- **Read-only.** With `FOLIO_READ_ONLY=true` the sidebar entry is gone. A deep link shows the read-only notice and no Save or Book due.

## Gotchas

- The `plans` preset ends on 2025-12-31, so later most of its plans are `DORMANT` (more than one interval overdue) and do not count into the monthly totals. Book a plan's due executions, or create one that starts today, to see it active.
- Renaming changes the URL, because the name is the plan's address.
- `autoGenerate` plans are booked by `PlanAutoBookingService` (backend): one `plan.execute` changeset per due plan, nothing written when nothing is due; a plan that fails (e.g. no price yet) is retried next hour.
- A plan whose security is inactive (retired) still books, manually and automatically, without a warning. This is intended: PP does the same (#531, closed as not planned). Do not report it as a bug.
