# Folio Design System

Authoritative UI specification for Folio's Web UI (React 19, Tailwind CSS v4, Radix/shadcn, Apache ECharts, PWA). Designed as a practical reference for both humans and coding agents.

**Living Handbook:** Open `/dev/components` in any running Folio instance (or the public demo) to inspect every token, primitive, overlay pattern, and page template live across Light/Dark mode and EN/DE locales.

---

## 1. 4-Tier Architecture

Composition flows strictly **upward** (Tier 1 → Tier 4). Lower tiers never depend on higher tiers, and pages never bypass lower tiers with raw HTML controls or ad-hoc color overrides.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Tier 4 · Page Templates & Modes                                         │
│   Analysis overview · Object detail · Maintenance mask · App page       │
├─────────────────────────────────────────────────────────────────────────┤
│ Tier 3 · Patterns & Containers                                          │
│   BottomSheet · DetailSheet · ConfirmDialog · ModalDialog · SplitView · │
│   MaskLayout & EditorPane · ListHeader + PagedList · ConfigurableList   │
├─────────────────────────────────────────────────────────────────────────┤
│ Tier 2 · Primitives                                                     │
│   Button · Input · Select · ColorPicker · Switch · Badge · FormField ·  │
│   EditableTitle · PageTabs · SegmentedControl · TimeframeBar · Notice · │
│   Fab · PageMenu · ChoiceList                                           │
├─────────────────────────────────────────────────────────────────────────┤
│ Tier 1 · Foundations & Tokens                                           │
│   Semantic colors (Light/Dark + WCAG AA pairs) · Typography &           │
│   tabular-nums · Spacing · Radii · z-Index · Breakpoints · Touch rules  │
└─────────────────────────────────────────────────────────────────────────┘
```

| Tier | Contents | Location | Rule |
|---|---|---|---|
| **1. Foundations** | CSS custom properties (`--folio-*`), color pairs, typography, `tap:` variant, chart theme tokens | `frontend/src/index.css`, `components/charts/chartTheme.ts`, `lib/color.ts` | Always use semantic tokens; never invent raw hex colors or `bg-negative text-white` in components. |
| **2. Primitives** | Theme-aware atomic controls with focus rings, `busy` double-click guards, ARIA roles, and 44 px touch targets | `frontend/src/components/ui/` | Never render raw `<input type="checkbox">`, `<input type="color">`, or ad-hoc styled `<button>` switchers. |
| **3. Patterns** | Composed overlays, dialogs, master/detail layouts, and paginated/configurable lists | `components/ui/`, `components/layout/`, `components/maintenance/` | Reuse canonical containers; never branch `desktop ? ModalDialog : BottomSheet` manually. |
| **4. Templates** | Page skeletons, top-bar scope, contextual `⋯` actions, and `< lg` header ownership | `frontend/src/pages/`, `lib/routes.ts` | Every route maps cleanly to one of the four page types. |

---

## 2. Tier 1 — Foundations & Tokens

### Semantic Color Tokens

Light mode uses a warm Notion-inspired palette (`:root`); Dark mode uses a Linear-inspired charcoal palette (`.dark`, screen-only so printing always uses light tokens).

| Token | Light | Dark | Role & Contrast Rule |
|---|---|---|---|
| `--folio-bg` | `#fbfbfa` | `#0b0c0f` | App canvas and desktop backdrop behind cards |
| `--folio-surface` | `#ffffff` | `#12141a` | `Card`, `PageSection`, sheets, dialogs, inputs |
| `--folio-surface-subtle` | `#f7f6f3` | `#15171e` | Table headers, subtle footer bands, info notices |
| `--folio-surface-hover` | `#f4f4f2` | `#191c24` | Row hover states, segmented control tracks |
| `--folio-border` / `-strong` | `#e6e5e1` / `#d3d2cc` | `#222631` / `#313647` | Dividers, card borders, popovers, focus/hover frames |
| `--folio-fg` / `-muted` / `-subtle` | `#1f1f1d` / `#686762` / `#71706a` | `#f3f4f6` / `#8b91a0` / `#7d8495` | Text hierarchy — all 3 levels hold WCAG AA ≥ 4.5:1 on `bg`, `surface`, and `surface-hover` |
| `--folio-accent` / `-fg` | `#4f46e5` / `#ffffff` | `#818cf8` / `#0b0c0f` | Primary action fill, active tab indicator, focus rings |
| `--folio-positive` / `-bg` | `#047857` / `#e6f5f0` | `#34d399` / `rgba(52,211,153,0.12)` | Positive returns, success notices |
| `--folio-negative` / `-bg` | `#cc2222` / `#fce9e9` | `#f87171` / `rgba(248,113,113,0.12)` | Negative returns, error messages, `variant="danger"` text |
| `--folio-negative-solid` / `-fg` | `#cc2222` / `#ffffff` | `#f87171` / `#0b0c0f` | Filled destructive confirmation (`variant="dangerSolid"`), error badges, swipe-to-delete — guarantees WCAG AA ≥ 4.5:1 in both themes |
| `--folio-warning` / `-bg` | `#a34a07` / `rgba(217,119,6,0.12)` | `#fbbf24` / `rgba(251,191,36,0.12)` | PP data warnings, read-only notices, alert badges |

**Chart Token Alignment (`components/charts/chartTheme.ts`):** Neutral chart tones (`textColor`, `mutedColor`, `borderColor`, `tooltipBg`, `tooltipBorder`, `accent`) mirror `index.css` directly. Only `positive` (`#16a34a` / `#22c55e`) and `negative` (`#dc2626` / `#ef4444`) stay intentionally more saturated so thin ECharts strokes and area gradients stay crisp on both backgrounds.

### Typography & `tabular-nums`

- **Fonts:** `Inter` (`--font-sans`) for UI; `JetBrains Mono` (`--font-mono`) for ISIN/WKN, hex codes, API key hints, backup IDs, and SHA-256 digests.
- **Mandatory `tabular-nums`:** Every currency amount, percentage, share count, date, and counter carries `tabular-nums` so table columns and live chart scrubbers never jitter.
- **Numbers by meaning:** An amount of money goes through `formatCurrency`, a share count through `formatShares`, a price per share (quote, purchase price, dividend per share) through `formatPrice`, a percentage through `formatPercent`; chart axes through `formatCompactAxis` (amounts), `formatPriceAxis` (prices) or `formatPercentAxis`. The formatter is what tells an amount from a price, so the wrong one shows a value that should be hidden, or hides one that should show (convention rule `intl-only-in-format`).
- **Hidden amounts (privacy mode):** `locale` from `usePortfolio()` carries the mode, so the formatters hide amounts and share counts by themselves and charts redraw. Count nouns go through `shareCountText` (singular would tell one share from many), a mask that opens a stored object with amounts shows `<AmountsGate>`, and everything that is not formatting (typed numbers, draft keys, requests) uses `language`. `./verify e2e --privacy` proves that no route leaks an amount.

| Role | Classes | Usage |
|---|---|---|
| Hero Figure | `text-3xl font-semibold tracking-tight tabular-nums` | `PageHeader figure=` (the single key figure of an overview page) |
| Detail / Pane Title | `text-xl md:text-2xl font-semibold tracking-tight` | `PageHeader variant="detail"` / `"pane"` |
| Section Title | `text-xl font-semibold tracking-tight` | `PageHeader variant="section"` (desktop) |
| Dialog / Sheet Title | `text-base font-semibold text-fg` | `BottomSheet`, `DetailSheet`, `ModalDialog` |
| Section Heading | `text-sm font-semibold tracking-tight text-fg` | `PageSection` headings (`h2`), top-bar compact title |
| Body / Row | `text-sm` | Table rows, form fields, body copy |
| Label / Meta | `text-xs` | `FormField` labels, hints, badges, subtitles |
| Micro Meta | `text-[11px]` | Count pills, timestamps, sidebar group headings |

### Breakpoints, z-Index & Touch Targets

Layout depends on the width only, never on the height, and switches at three fixed boundaries:

| | Phone | Tablet | Desktop | Wide |
|---|---|---|---|---|
| **Width** | below 768 px | 768–1023 px | 1024–1279 px | from 1280 px |
| **Tailwind** | no prefix, `max-md:` | `md:` | `lg:` | `xl:` |
| **TypeScript** (`lib/breakpoints.ts`) | `BELOW_TABLET` | `FROM_TABLET` | `FROM_DESKTOP` | CSS only |
| **Shell** | top bar with menu button and drawer, ⋯ sheet, page title in the bar | header with menu button and drawer, brand and the global controls | permanent sidebar (collapsible), header with the global controls | as desktop, header buttons with labels |
| **Fullscreen chart** (`FullscreenCard`) | whole screen | whole screen | content area beside the sidebar | as desktop |
| **Lists** | cards | tables | tables | tables |
| **Secondary columns** (`secondary: true`) | not on the card | hidden | hidden | shown |
| **Sheets** (`BottomSheet`, `DetailSheet`, `Select`) | from the bottom edge | centered dialog, side panel, popup | as tablet | as tablet |
| **Split panes** (`SplitView`, `MaskLayout`) | one pane | one pane | two panes | two panes |
| **Touch targets** (`tap:`) | 44 px | 44 px with a coarse pointer | 44 px with a coarse pointer | 44 px with a coarse pointer |

- **One source:** the boundaries are Tailwind's own, in rem, so a larger browser font size moves JS and CSS together. CSS uses the variants (`md:`, in a stylesheet `@variant md` or `theme(--breakpoint-md)`), TypeScript the queries from `lib/breakpoints.ts` (`useMediaQuery`, or `matchesMedia` in an event handler), scripts `BREAKPOINT_REM`. A number anywhere else fails `npm run check` (`width-boundary`).
- **z-Index layers:** `z-10` sticky desktop editor bar & split handle · `z-20` sticky `PageTabs` · `z-30` sticky app top bar, phone `Fab`, fixed phone editor bar · `z-40` floating brand (from `md`) · `z-[44]` fullscreen chart below `lg` (from `lg` it stays under the top bar at `z-20`) · `45` chart scrub popup · `z-50` sheets, dialogs, popovers, selects, menus · `z-[60]` skip link & `Snackbar`.
- **Touch Target Principle (Compact Visual + 44 px Hit Area):**
  - The custom `@custom-variant tap` (`index.css`) matches both phones (below `md`) and touch screens at any width (`pointer: coarse`, e.g., tablets).
  - **Standard controls** (`Button`, `Input`, `Select`, `Switch`, nav items) stay compact on mouse desktop (`h-8`–`h-9`) and grow visibly to `44 px` (`tap:h-11` / `tap:min-w-11`) on touch input.
  - **Compact pills & mode switchers** (`SegmentedControl`, `TimeframeBar`, `Button size="pill"`) remain **visually slim (`h-8`, 32 px)** on touch so toolbars never look bloated, while reaching the full 44 px vertical hit area through an invisible `::after` extension (`relative tap:after:absolute tap:after:inset-x-0 tap:after:-inset-y-1.5 tap:after:content-[""]`). `::before` stays reserved for visual indicators (such as the active underline dash in `TimeframeBar`).

---

## 3. Tier 2 — Primitives

### Button Role Matrix

Every `<Button>` carries one explicit semantic role.

| Variant | Appearance | Allowed Uses | Forbidden Uses |
|---|---|---|---|
| **`default`** | Filled accent (`bg-accent text-accent-fg`) | The **single** primary action of an area: Save, Create, Apply, Confirm, Import, or `PrimaryAction` on `editing: true` pages. | Never place two `default` buttons side-by-side in the same footer or header; never use for Cancel or navigation. |
| **`secondary`** | Surface fill + border (`bg-surface border-border text-fg`) | All regular secondary actions: **Cancel, Reset, Discard** in dialogs/sheets/forms, navigation actions ("To security"), and toolbar buttons ("Columns", "Check"). | Not for the primary confirmation of a dialog. |
| **`edit`** | Light accent tint (`bg-accent/15 border-accent/40 text-accent`) | Exclusively for **Edit** triggers (e.g., `BookingSheet`). | Not for Create, Save, or generic links. |
| **`danger`** | Red text + subtle red hover (`text-negative hover:bg-negative-bg`) | **Trigger** for a destructive action (e.g., Delete on the left of `EditorPane`, "Remove key" in a sheet body, trash icon in editors). | Never fake with `variant="ghost" className="text-negative"` (flagged by `no-adhoc-danger-button`). |
| **`dangerSolid`** | Filled high-contrast red (`bg-negative-solid text-negative-fg`) | **Exclusively** for the final confirmation inside a destructive `ConfirmDialog`: delete, remove, and restoring a backup (it replaces the current file). | Never use in regular views, toolbars, or unconfirmed rows; never fake with `bg-negative text-white`. |
| **`ghost`** | Transparent, muted text (`text-fg-muted`) | Icon buttons (`✕`, `⋯`, back arrow, sidebar toggle) and subtle borderless inline actions. | **Forbidden** for Cancel, Reset, or Discard next to a primary button in any dialog or sheet footer. |
| **`pill` / `pillActive`** | Rounded compact pill (`size="pill"`, `h-8` + `::after` hit area) | Compact range/filter pill strips (e.g., fullscreen `TimeframeBar`). | Not for form or footer actions. |

- **Async actions:** Always pass `busy={mutation.isPending}` so `Button` swaps its icon for a spinner, sets `aria-busy`/`aria-disabled` (preserving keyboard focus), and blocks double clicks via `useRepeatGuard`. Never hand-roll `animate-spin`.
- **Footer sizing:** Keep every button within one footer at the same `size`.

### Form Controls & `ColorPicker`

- **`FormField` + `Input`:** Standard height `h-9` desktop / `tap:h-11` touch. Numeric inputs parse through `lib/numberInput` (`parseNumber`, `parseWholeNumber`), never raw `Number()`/`parseFloat`/`parseInt`.
- **`Select`:** `SelectTrigger` defaults to `size="md"` (`h-9 tap:h-11 text-sm`) to match `Input` in forms without manual height overrides; pass `size="sm"` (`h-8 tap:h-11 text-xs`) for compact desktop topbars and toolbars. On phones (`< md`), `SelectContent` automatically opens as a dimmed bottom sheet.
- **`Switch`:** Required for all boolean settings; raw `<input type="checkbox">` is forbidden (`no-raw-checkbox`).
- **`ColorPicker` (`components/ui/ColorPicker.tsx`):** Replaces native `<input type="color">` (`no-raw-color-input`):
  - **Responsive container:** Anchored popover on desktop (`>= md`), Folio `BottomSheet` on mobile (`< md`).
  - **16 curated colors (`COLOR_PALETTE` in `lib/color.ts`):** Chart-harmonious colors tested in both Light and Dark modes (4×4 at 48 px on touch, 8×2 at 32 px on desktop mouse, keyboard arrow navigation, contrast-checked checkmark via `contrastInkFor`).
  - **Custom color support:** Validated `#RRGGBB` monospace hex input + expandable pure-React 2D HSV saturation/brightness square and hue slider so any color imported from Portfolio Performance remains losslessly editable.
  - **Contextual secondary helpers:** Optional `parentColor` ("Inherit parent") and `usedColors` ("Auto colour", picks the least-used swatch via `pickAutoColor`), always rendered as `variant="secondary"` buttons.
- **`EditableTitle` (`components/ui/EditableTitle.tsx`):** Inline-editable heading for maintenance masks (wired via `PageHeader editableTitle=` so `[data-page-title]` and top-bar scroll takeover stay intact):
  - **View mode:** Large heading plus compact `variant="ghost"` pencil button (`tap:h-11 tap:w-11` on touch). Clicking or tapping either the title or the pencil enters edit mode; hovering the title shows a subtle background affordance on hover-capable devices.
  - **Edit mode:** Auto-focused `<Input>` with `variant="default"` Save (`Check`, `busy` guard) and `variant="secondary"` Cancel (`X`) buttons (`gap-2`), supporting `Enter` to save, `Escape` to cancel, empty/unchanged validation, and inline `MutationError`.
  - **Read-only (`disabled`):** Renders a clean static heading with no edit trigger or hover interaction.

### Choosing one of several

- **`Select`:** many short options (currencies, accounts, watchlists).
- **`ChoiceList`** (`components/ui/ChoiceList.tsx`): a few options that need a second line to choose between, with an optional small visual on the right (trading venues, quote sources with a `Sparkline`). The whole row is the target; an option that is not available yet stays visible but disabled and says why, and the list's `footer` holds the link that unlocks it or the button that unfolds more.
- **`SegmentedControl`:** two or three modes of a view, see below.

### Explaining a figure

`FigureInfo` (`components/domain/FigureInfo.tsx`) is the only way to explain a key figure: an info button of 16 px (44 px to touch) that opens a `BottomSheet`, so it works by tap, keyboard and screen reader and Back closes it. Its texts are `figures.<id>` (`lib/figures.ts`): what the figure means, how it is worked out, an example.

- **Where:** beside the label (`KpiCard explains=`), the section title (`PageSection info=`), the count of a list (`ListHeader info=`) or in a tile's header (`figures` of the `WidgetDefinition`). One button explains everything shown at its place. Never in a row of a list.
- **Not** where the sentence already stands next to the figure (Risk card), and never as a hover-only `title`.
- **Texts are checked against PP core**, not written from memory; a new figure needs an entry in every language (`figures.test.ts`).

### Navigation & View Switchers

| Purpose | Component | Behavior |
|---|---|---|
| Different views of a page (e.g., General \| Quote sources \| Rules) | `PageTabs` + `TabPanel` | Gliding underline, sticky under top bar on phones (paired with sticky `ListHeader` below via `--folio-sticky-top`), phone swipe across all app `PageTabs` (ignores charts/inputs/scrollers). Never nest tab bars. |
| Mode inside one view (e.g., Monthly \| Yearly, Preview \| Edit) | `SegmentedControl` | Compact pill (`h-8` + 44 px `::after` hit area) with sliding thumb. |
| Presentation switch of the same list (e.g., List \| Donut) | `ListHeader views=` | Rightmost control in the list header so it never shifts position. |
| Chart range selection | `TimeframeBar` + `PeriodPicker` | 6 fixed presets, `1D` before them where the page has a day view, + custom PP reporting periods (`h-8` + 44 px `::after` hit area). |

---

## 4. Tier 3 — Patterns & Containers

### Dialog & Sheet Matrix

| Use Case | Component | Mobile (`< 768 px`) | Desktop (`>= 768 px`) |
|---|---|---|---|
| Short settings, filters, pickers (API key, columns, periods, color picker, security: `SecurityField`) | **`BottomSheet`** | Bottom sheet (`rounded-t-2xl`, drag handle, swipe-to-close, `max-h-[85dvh]`) | Centered fixed-width dialog (`w-[28rem]`, `rounded-xl`) |
| Event row details (booking, trade, backup, activity log) | **`DetailSheet`** + **`DetailFields`** | Bottom sheet | Right side panel (`420 px` wide, full height) |
| Search / filter tree sheets | **`BottomSheet`** (`tall` + `pinned={<SearchInput />}`) | Fixed top edge (`top-16`), keyboard-safe pinned search | Fixed-height dialog or side panel (`panel`) |
| Confirmations (delete, restore, apply split; also a removal inside a sheet, where a `Snackbar` with undo is out of reach) | **`ConfirmDialog`** | Compact centered dialog (`size="sm"`) | Centered dialog (`max-w-sm`) |
| Multi-step workflows (PDF/CSV import) | **`ModalDialog size="lg"`** | Near-full-viewport dialog (`max-h-[90dvh]`) | Wide dialog (`max-w-3xl`) with scrollable body & subtle footer |

`ModalDialog` supports `size="sm" | "md" | "lg"`. Never branch `desktop ? <ModalDialog> : <BottomSheet>` manually — `BottomSheet` already adapts at `md`.

### Footer & Destructive Action Rules

1. **Mandatory `secondary` Cancel / Reset / Discard:** Every sheet and dialog footer pairs `variant="secondary"` (left) with `variant="default"` (right) — or `variant="dangerSolid"` inside a destructive `ConfirmDialog`. Never use `variant="ghost"` for Cancel/Reset/Discard.
2. **Option-B Body Destructive Action (default for sheets with a remove/delete action):** Keep the footer a clean 2-button pair (Cancel + Save) and place the secondary destructive trigger (e.g., "Remove key" in `QuoteSourcesSettings`) inside the sheet body below the form, separated by `border-t border-border pt-3` and styled with `variant="danger"`.
3. **3-Action Mobile Footer Fallback:** Masks: see [The Mask Pattern](#the-mask-pattern). If a sheet ever genuinely requires 3 real footer actions on mobile, stack the extra action **above** the primary Cancel + Save row so the primary 2-button pair remains anchored at the very bottom — never squeeze 3 buttons onto one 375 px row.
4. **`ConfirmDialog`:** Always use `ConfirmDialog` for confirmations (`tone="default"` or `tone="danger"`). It enforces `secondary` Cancel + `default`/`dangerSolid` Confirm, blocks dismissal while `busy`, and renders errors inline via `MutationError`.

### Lists & Master/Detail Containers

- **`ListHeader` + `PagedList`:** `ListHeader` sits directly above `PagedList` outside `QueryState` (preserving input focus while typing) in fixed order: summary/count → mobile sort → search → filter (`FilterGroup` chips) → view switch. Every `PagedList` declares `rowType` (`object` | `aggregate` | `event` | `choice` | `display`) enforcing "one row = one action" (rows that lead to a page pass `getRowHref` with its path, for a new tab), and auto-loads via `InfiniteScrollSentinel`. A list divided into categories passes `groups`: a category is a tinted row with its subtotals under the same columns, and the row is the button that folds it (Holdings, "Group"). A matrix passes `layout`: a table only where its columns fit, else cards that list the filled cells (Earnings, "By year"), never a table that scrolls sideways.
- **`ConfigurableList` + `ColumnsEditor`:** User-chosen, ordered columns; brings its own `ListHeader` with a sort control on phones (`header` adds search and filter). `useColumnChoice` keeps the choice on the device and gives the ⋯ entry `Customize columns`; `usePriceColumns` has the price columns every list of securities offers. A list whose rows are no `ConfigurableList` (Holdings with its categories) uses the same three parts with `PagedList`.
- **`ReorderList`:** Any list the user puts in order. The handle of a row can be dragged (the rows stay still, a line marks the drop position), takes the arrow keys, and opens up/down buttons when pressed, so no move depends on dragging (WCAG 2.2, 2.5.7). Never hand-roll drag sorting or add a library for it. A grid of tiles uses the same behaviour through `useReorder` with a `locate` of its own (`TileArrangement`).
- **`SplitView`:** Resizable two-pane layout active from `lg` (1024 px) with persisted pane width; the main pane keeps at least 360 px. Without a main pane the side pane takes the full width (`MaskLayout fullList`: a list with columns while nothing is open).
- **Wide tables:** `DataTable` keeps its first column in place once the columns do not fit, on the row's own background, with a thin edge while scrolled. So every row background has to be opaque (`SELECTED_ROW`).

---

## 5. Tier 4 — Page Templates & Header Hierarchy

Every route in `lib/routes.ts` belongs to one of four page types:

| Page Type | Examples | `topBarScope` | Contextual Actions | Filled Primary / FAB? |
|---|---|---|---|---|
| **Analysis overview** | Overview, Holdings, Transactions, Accounts & Depots (the list), Allocation, Dividends, Trades | `analysis` (file + account/depot + category + import/quotes) | `usePageActions`: desktop top bar **`PageActionBar`** (all contextual actions in one `⋯` menu); phone shell `⋯` sheet | **No** — keeps analysis pages calm |
| **Object detail** | Security detail (`/securities/:id`), Account/Depot detail (`/accounts/:id`) | `object` (file + import/quotes) | `usePageActions` (`PageActionBar` `⋯` menu on desktop, shell `⋯` sheet on phones); `PageHeader variant="detail"` | **No** |
| **Editing / Maintenance mask** (`editing: true`) | Watchlists, Securities, Classifications, Files, plus contextual masks (`/data/accounts`, `/data/transactions`, `/data/plans`) | `object` (file switcher locked on unsaved edits) | `PrimaryAction` (filled button in header from `md`, `Fab` on phones, hidden while an editor is open); primary object actions (inline `EditableTitle`, Delete) directly visible in the mask header; Save/Discard/Delete in `EditorPane` | **Yes** (single primary create/save action) |
| **App page** | Settings, Log, Alerts | `app` (no portfolio filters, no import/quotes) | Inline controls or `BottomSheet` | Only for saving settings (`default`) |

### Desktop `PageActionBar`

On desktop, `PageActionBar` (`components/ui/PageMenu.tsx`) renders **all** contextual page actions inside a single `⋯` dropdown menu. The shell adds the app-wide `Theme` entry (`System`, `Light`, `Dark`) at the end, below `lg` also the privacy switch, so the menu exists on every page. This keeps every analysis and detail top bar calm and guarantees one predictable entry point across the entire app.

### Share image

A view offers itself as an image with one call, `useShareImage(model)`; the shell adds the ⋯ entry and the sheet, also without write access. The `ShareModel` (`lib/shareImage/model.ts`) carries figures, not texts: `layoutShareImage` formats and places them, so an image without amounts is made without them, and Vitest proves that nothing overlaps or leaves the image. Charts come as ECharts options and are drawn off screen. Amounts are off at every opening, independent of privacy mode. No image for booking lists, accounts and maintenance masks.

### The Mask Pattern

A mask is the form for one object. Every mask is an `EditorPane` (`components/maintenance/MaskLayout.tsx`), and what is no form but takes a mask's place (a search step, a gate) is a `MaskFrame`, the same frame without the form. A page never builds title, Back or footer of its own.

| Part | Rule |
|---|---|
| **Title** | In the head of the card, `text-xl`, as large as the title of a management page. A new object: "New …"; a stored one: its name, with its facts on the line below. No badge that repeats where the page is. |
| **Width** | Beside its list (`variant="pane"`) the mask fills the pane. On a page of its own (`variant="detail"`) it is at most `max-w-3xl`. `wide` is for a mask that arranges things (dashboard tiles), not for fields. |
| **Fields** | `FieldRow` puts two fields side by side from `sm`; a field alone in a row takes the whole row. Every gap between rows is the same. |
| **Back** | "Back", never "Back to …": it leads to where the user came from. Above the card on tablets, and on desktop for a page of its own; phones have it in the top bar. |
| **Footer** | `MaskFooter`: Delete and the mask's further actions left, what is still missing and the pair Cancel/Discard + Save right. All buttons have the default size. |
| **Cancel / Discard** | A new object always has **Cancel** (drops it and leaves). A stored one has **Discard** as soon as something is changed, and nothing before: there is nothing to cancel. |
| **Delete** | `variant="danger"` with the trash icon, only for a stored object, its icon on the left edge of the fields; always asks through `ConfirmDialog`. |
| **Phones** | The fixed bar holds only Cancel/Discard and Save. Delete and the further actions stand at the end of the form, so four buttons never share a row and Delete is not next to Save. |

**Lists of a mask** are a `MaskList`: name, facts below, at most one value at the right, chevron; the same row on every width and no column heads (an overview with several columns stays a `PagedList` whose phone row is built with `MaskRow`; the securities list gets heads once the user adds columns). Lists the user puts in order are a `ReorderList`.

**New** is always the page's `PrimaryAction`: filled button in the page header from `md`, `Fab` on phones, never a link inside a card. It stays enabled while the form for a new object is open.

**Sidebar:** the entry a mask belongs to (`parent` in `lib/routes.ts`) is highlighted, also for masks that are opened from a `⋯` menu. A folded section unfolds while one of its pages is open.

### `MaskLayout` `< lg` Single-Owner Header Hierarchy

Maintenance masks pair a collection list with an `EditorPane` inside `MaskLayout` (`components/maintenance/MaskLayout.tsx`):
- **From `lg` (1024 px):** Both panes are visible side-by-side (`SplitView`). The collection `header` sits above both panes; the title of `EditorPane` is an `h2`. When Save is not possible yet for a reason the form does not show by itself, pass it as `blocked`: it appears next to the disabled Save.
- **Below `lg` (phones `< 768 px` and portrait tablets `768–1023 px`):** Only one pane is visible at a time. `MaskLayout` owns the collection `header` prop and **unmounts it whenever `selected` is `true`**. This guarantees parent and child `PageHeader` instances never stack visually or fight over `[data-page-title]` in the top bar.

### `/data/accounts` Two-Column Accordion

`/data/accounts` manages two equal, compact entity collections (cash accounts and securities depots) reached through the `⋯` menu on Accounts & Depots (`Manage accounts & depots`, `New account`, `New depot`). Instead of `MaskLayout`'s `SplitView`, it renders one page header above two side-by-side cards from `lg` (`Accounts` left, `Depots` right; stacked cleanly on `md..lg`; two `PageTabs` on `< md`). It follows the mask pattern with two differences:
- **Two kinds of New:** `New account` is the `PrimaryAction`, `New depot` a `secondary` button beside it. On phones the `Fab` creates what the open tab lists.
- **The form unfolds in the row** (`EditorPane variant="inline"`): the row stays as it was and names the object, so the form has no title, and its footer stands below the fields on every width. A form for a new object opens on top of its list, with a title.

Totals end on the line of the amounts they sum. Retired items sit in a collapsible disclosure below the active ones.

---

## 6. Enforcement & Living Handbook

The design system is enforced continuously in CI rather than relying on prose alone:

| Guard | Mechanism | What It Catches |
|---|---|---|
| **Living Handbook** | `/dev/components` (`DevComponentsPage.tsx`) + `gallery` rule in `check-conventions.mjs` | Every shared component in `components/ui/` and `components/layout/` must be imported and demonstrated in the 4-tier gallery. |
| **Semantic danger buttons** | `no-adhoc-danger-button` (`check-conventions.mjs`) | Rejects `bg-negative` + `text-white` and `variant="ghost"` + `text-negative`; enforces `variant="danger"` / `variant="dangerSolid"`. |
| **Canonical form inputs** | `no-raw-checkbox`, `no-raw-color-input` (`check-conventions.mjs`) | Rejects `<input type="checkbox">` (use `Switch`) and `<input type="color">` (use `ColorPicker`). |
| **Responsive sheets** | `domain-dialog-sheet` (`check-conventions.mjs`) | Ensures domain settings/short forms use `BottomSheet` rather than `ModalDialog` (except multi-step `ImportModal` using `ModalDialog size="lg"`). |
| **Touch target sizing** | `tap-size` (`check-conventions.mjs`) + `audit-ui` | Rejects `tap:h-*`/`tap:w-*` below `11` (44 px) in pages/masks and verifies 44 px hit areas on phone and `--touch on` viewports. |
| **Single `< lg` mask header** | `e2e-smoke.mjs` (`phone-375` & `tablet-768`) | Asserts exactly one visible (and total) `[data-page-title]` on every `/data/*` detail route below `1024 px`. |
| **Editing vs. Analysis buttons** | `e2e-smoke.mjs` (`editing: true` check) | Fails if an `editing: true` nav route lacks its `PrimaryAction`/`Fab` or an analysis route floats one. |
| **Accessibility & Theme Parity** | `e2e-smoke.mjs` (axe-core WCAG 2.1 AA across phone/desktop × light/dark) | Guards `/dev/components` and every app route against contrast regressions, ARIA errors, and console/API failures. |
