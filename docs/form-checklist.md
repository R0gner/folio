# Edit form checklist (v0.3)

Every form that changes stored data (portfolio objects, settings, credentials) does all of the following. The
right column names what catches a miss today; "review" means nothing does yet, so check it by hand and add a
check once the same miss happens twice (AGENTS.md section 6).

| # | The form ... | Enforced by |
|---|---|---|
| 1 | Writes through the one path for its data: portfolio files via an operation (`POST /changes`, `MutationExecutor`), settings via `SettingsStore`. | `ArchitectureTest` (`savePrimitivesOnlyFromTheModeledWritePaths`, `rawFileWritesOnlyInKnownClasses`) |
| 2 | Sends the version it loaded (settings: `expectedVersion`, from the read's `version`) and keeps it with an unsaved draft, so a draft never claims a newer base than it saw. Masks of portfolio objects: `useDraft` remembers the stored value each edit began from. | API: `SettingsRevisionApiTest`, `SettingsStoreTest`; client: `useDraft.test.ts`, else review |
| 3 | Shows a conflict (409 `rules-changed`, `keys-changed`, ...) inline with a reload: `<MutationError mutation={m} onReload={...} />`, or, where overwriting is a sensible choice (accounting rules), a `Notice` with Reload and "Save anyway" (resends without `expectedVersion`). Masks of portfolio objects pass their draft to `EditorPane` (`draft={draft}`); a form without it uses `useGuardedSave` with `DraftConflict`. Reload shows the current data and never resubmits on its own. | portfolio objects: e2e smoke (`checkStaleDraft`); rest review |
| 4 | Is all or nothing: the server validates every entry before applying any; a rejected request changes nothing in memory or on disk. | `WritePropertiesTest` (portfolio), `SettingsStoreTest` + `SettingsRevisionApiTest` (settings), `QuoteSourcesTest.aRejectedKeyRequestChangesNothing` |
| 5 | Treats the server as the validator: errors carry an `ErrorCode` and show translated next to the field or in `MutationError`; client hints (`FormField hint`, `min`/`max`, disabled Save) only mirror server rules, never replace them. | `everyErrorCodeIsTranslated`; mirroring: review |
| 6 | Keeps unsaved input when the user leaves (draft in `usePersistentState`) or asks before discarding it; Discard is explicit. | review |
| 7 | Works by keyboard: first field focused, Enter submits through the Save button (`form` id, so it shares the busy guard), Escape closes; no serious/critical axe violation. | e2e smoke axe on the route (`./verify e2e`, CI `Docker image`); open dialogs: review |
| 8 | Save is `<Button busy={m.isPending}>`; the result shows visibly (value, status line or `MutationError`), never as a toast. | `check-conventions.mjs` (no hand-rolled spinner); rest review |
| 9 | Has no hard-coded text; every new key exists in `en` and `de`; text stays minimal (no explanations the label already gives). | ESLint `no-restricted-syntax`, `check-i18n.mjs` — CI `Frontend` |
| 10 | Opens in a short-form sheet (`BottomSheet`: phone bottom sheet, centered dialog from `md`) or sits inline in a `PageSection` and is usable at 375 px. | e2e smoke at phone size for the route; `check-conventions.mjs` (`domain-dialog-sheet`) for domain settings/forms; review for the open form |
| 11 | Is hidden or disabled in read-only mode (`health.readOnly`, Demo Mode); the server answers 403 anyway. | `WriteApiAndSafetyTest` (portfolio writes); settings and client: review |
| 12 | Lives on a route the e2e smoke opens (`NAV_ROUTES`, or the tab list in `frontend/scripts/e2e-smoke.mjs`) and has a Feature Map entry with the conflict path. | `e2e-smoke.mjs`, `check-feature-map.mjs` |
