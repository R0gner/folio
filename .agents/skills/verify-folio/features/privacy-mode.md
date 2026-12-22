# Privacy mode (hide amounts)

One switch hides every amount and share count in the app; percentages, returns, prices and dates stay. It is remembered per device (browser), not per portfolio file, and also survives a reload.

## Sub-features

- `privacy-toggle` switches the mode: an eye in the desktop top bar on every page; below `lg` the entry `Hide amounts` / `Beträge ausblenden` in the ⋯ menu, and while the mode is on a highlighted crossed-out eye directly in the top bar (`Show amounts` / `Beträge anzeigen`).
- `privacy-hidden-values`: amounts, gains, balances, fees, taxes and share counts read `•••`; a sign and the gain/loss colour stay. A missing value stays `—`.
- `privacy-visible-values`: percentages, returns, weights, quotes, average purchase price, dates and the number of bookings or positions.
- `privacy-charts`: amount axes have no labels, price and percentage axes keep theirs. The popup of the overview's value chart shows the return instead of the value; a cashflow bar lists dates and booking types.
- `privacy-masks`: editing a stored booking or savings plan shows `Amounts are hidden` with a `Show amounts` button instead of the fields, and so does duplicating a booking. Masks for new entries stay usable.
- `privacy-log`: changed amounts and share counts in the Log's details read `•••`; percentages and dates stay.

## How to get to it (user POV)

- Desktop (from 1024 px): the eye at the right end of the top bar.
- Phone and tablet: ⋯ → `Hide amounts`; the eye in the top bar shows them again.
- From a closed editor: `Show amounts`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Hide on desktop.** `$CTRL browser open / --viewport 1440x900`, then `$CTRL browser click --role button --name "Hide amounts"`. Total value, gain, cash and the chart's value axis show no digits; TTWROR and IRR do. The button is now named `Show amounts`.
- **It survives a reload.** `$CTRL browser open /holdings --viewport 1440x900`: market values read `•••`, prices and weights stay.
- **Phone.** `$CTRL browser open / --viewport 375x812`: the eye is in the top bar while hidden; after `$CTRL browser click --role button --name "Show amounts"` it is gone, and ⋯ (`More`) offers `Hide amounts`.
- **Editor.** With amounts hidden open a stored booking (`/data/transactions/<uuid>`): `Amounts are hidden`, no fields. `Show amounts` brings the form back, with an unsaved draft intact.
- **Proof that nothing leaks.** `./verify e2e --privacy` starts one scenario twice, the second time with all amounts and share counts times ten, hides amounts in both and compares every text, control name, field value and canvas text on every route, with chart popups, other views and a row's sheet open. Any difference fails.

## Gotchas

- It protects against people looking at the screen; it is no access control. The API, MCP, downloads and the portfolio file contain the real numbers.
- Free text (notes, accounting rules, names) is shown as written, also when it contains an amount.
- What the user types into a mask for a new entry is visible.
- The shape of a value chart stays visible; only its scale is hidden.
- `./verify e2e --privacy` switches plans to manual first: automatic plans book 30 s after the start, at a different moment in each of the two instances.
