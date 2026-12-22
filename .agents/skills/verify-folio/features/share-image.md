# Share a view as an image

⋯ → `Share image` / `Bild teilen` makes a PNG laid out for sharing (title, date, chart, complete list) and shows a preview. It is made in the browser; nothing is uploaded. Amounts are left out until `Show amounts` / `Beträge zeigen` is turned on, every time anew.

## Sub-features

- `share-preview` shows the image; it is 1080 px wide, light or dark like the app, in the app's language.
- `share-amounts` adds amounts to the image. Off at every opening, whether or not privacy mode hides amounts in the app. Not there for images that have none (security, monthly returns).
- `share-send`: `Share` opens the system's dialog on touch devices that can share files, `Copy` puts the PNG on the clipboard elsewhere. Both need HTTPS or `localhost`.
- `share-save` downloads `<title>-<date>.png`, always available.
- `share-allocation`: Allocation in its donut view, on the category that is open; Holdings in its donut view. Up to 20 rows, then `+7 more`. Negative categories are in the list, not in the ring. With an account, depot or category filter the image says `Part of the portfolio`.
- `share-overview`: the performance chart of the Overview with total value, gain, TTWROR, IRR and drawdown. Without amounts it shows the return curve instead of the value; with a comparison the benchmarks and their returns, where accounts, depots and groups are only called `Account`, `Depot 1`, `Depot 2`, … because their names are private.
- `share-security`: price chart of a security with the change in the period, price and ISIN; no bookings. Also a button beside the chart. Needs two prices.
- `share-earnings`: Income & Costs, the open tab: bars by the chosen grouping, sums, securities with their number of bookings. Without amounts the bars have no scale.
- `share-holdings`: Holdings in its list view, in the order on screen: weight and gain in percent, the value with amounts. All accounts are one row `Cash`; a search leaves out cash and total. Grouped by a classification, the image has the categories (bold, with their color) and below them the positions of those that are unfolded; accounts are one row `Cash` per category.
- `share-monthly`: Performance, the monthly returns of up to 10 years.

## How to get to it (user POV)

- Desktop and tablet: ⋯ (`Actions`) in the top bar of Overview, Holdings, a security, Performance, Allocation (donut view) or Income & Costs → `Share image`.
- Phone: ⋯ (`More`) → `Share image`.
- Also in read-only mode, where it is the only entry of the desktop menu.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open.** `$CTRL browser open /taxonomies --viewport 1440x900`, `$CTRL browser click --role button --name "Actions"`, then `$CTRL browser click --role menuitem --name "Share image"`. The dialog shows the ring, the categories with percentages and no amount.
- **Amounts.** `$CTRL browser click --role switch --name "Show amounts"`: the total appears in the ring and an amount in each row. Close and open again: the switch is off.
- **Phone.** `$CTRL browser open /taxonomies --viewport 375x812`, `$CTRL browser click --role button --name "More"`, then `$CTRL browser click --role button --name "Share image"`: a sheet from below. Back closes it.
- **Proof.** `./verify e2e` opens each image on phone and desktop (Holdings: donut and list; one route with `--only /holdings`), checks that it is not empty, saves and copies it. `./verify e2e --privacy` compares the text drawn into the image.

## Gotchas

- Over plain `http://` with a host name browsers allow neither sharing nor copying; then only `Save` is there.
- Headless Chrome on Linux cannot share files, so a phone-sized run shows `Copy` instead of `Share`.
- The `--scenario` presets have no classifications; the default fixtures have.
- Views without an image (booking lists, accounts, masks, the treemap and history of Allocation) have no such entry.
