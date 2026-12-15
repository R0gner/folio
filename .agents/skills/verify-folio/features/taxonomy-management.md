# Classification Management

The classification mask (`/data/taxonomies/{id}`) edits one taxonomy: its category tree, the taxonomy itself, and the securities and accounts assigned to a category. There is no sidebar entry, because the Allocation view (`/taxonomies`) already shows every taxonomy: its ⋯ menu offers `Edit classification` / `Klassifizierung bearbeiten` (the selected taxonomy) and `New classification` / `Neue Klassifizierung`. Both are hidden in read-only and demo mode. Assigning a security to categories lives on the securities mask's `Classification` tab.

## Sub-features

- `taxonomy-create` (`/data/taxonomies/new`) creates an empty taxonomy or one from a PP template (asset classes, regions, MSCI regions, GICS, GICS sectors, simple industries, Kommer, security type). An empty name takes the template's name. Op: `taxonomy.create`.
- `taxonomy-edit` (header button `Classification` / `Klassifizierung`, `?category=__taxonomy`) renames or deletes the taxonomy (with a confirmation). Ops: `taxonomy.update|delete`.
- `category-tree` lists the categories depth-first, indented, with their colour. From 1024 px the list sits left and the editor right; below that (phones and portrait tablets), one pane renders at a time and `MaskLayout` unmounts the parent taxonomy header while an editor is open so only the active pane title exists.
- `category-edit` (`?category={id}`, `?category=new&parent={id}`) edits name, colour (via Folio's `ColorPicker` — desktop popover / mobile bottom sheet with 16 curated chart-harmonious swatches, validated `#RRGGBB` input, expandable custom HSV spectrum, and secondary "Inherit parent" / "Auto colour" helpers), target weight in % of the parent (PP's rebalancing weight, 0–100, two decimals), parent (not itself or a descendant) and note. A new category defaults its weight to what the siblings leave free, as PP does; changing its parent moves an untouched default to the new parent's free share while a typed weight stays. Delete removes the category with its sub-categories and assignments after a confirmation. Save and Discard clear the draft in every UI language, so a value saved in one language is not shadowed by a stale draft from another (#536). Below the editor, the assigned securities and accounts are listed with their share. Ops: `category.create|update|delete`; read: `GET /api/v1/files/{id}/taxonomy-structure`.
- `security-classification` (securities mask, `?tab=classification`) shows every taxonomy with the security's categories and shares. `Assign category` adds a row with the free share, at 0 % when the taxonomy is already full (a hint says every assignment needs a share above 0 %); a row's × removes it; `Save` replaces the security's assignments in that taxonomy (`taxonomy.assign`). Shares above 100 % in total block saving. Unsaved shares are kept per security and taxonomy until Save or Discard (cleared for every UI language), and the row's remove button and the editor's colour swatch are 44 px touch targets on phones and touch screens; read-only mode shows the notice and disables the rows.

## How to get to it (user POV)

- Allocation (`/taxonomies`): ⋯ → `Edit classification` or `New classification`.
- Securities mask: select a security → `Classification` tab.
- Deep links: `/data/taxonomies/{id}`, `?category={id}`, `?category=new&parent={id}`, `/data/taxonomies/new`, `/data/securities/{uuid}?tab=classification`.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **From the view.** Open `/taxonomies --viewport 1440x900`, then ⋯ (`Actions`) → `Edit classification`. The URL becomes `/data/taxonomies/{selected id}` and the list shows the categories.
- **New category.** Press `New category`, enter a name, press `Create`. The URL gets `?category={new id}`; `GET .../taxonomy-structure` lists it.
- **Weight.** Enter `12.5` (EN) in `Target weight %` and press `Save`. The structure shows `weight: 1250`. `12,5` in EN blocks Save.
- **Assignment.** Open `/data/securities/{uuid}?tab=classification`, change a category in one taxonomy and press that card's `Save`. The structure lists the security under the new category.
- **Read-only.** With `FOLIO_READ_ONLY=true` the ⋯ entries are gone. A deep link shows the read-only notice and no Save.

## Gotchas

- Category names must be unique among siblings; a duplicate answers 409 with the server's message.
- Template names come from PP in the server's language.
- Reordering categories (PP drag and drop) is only in the API (`category.update` with a position), not in the mask yet.
