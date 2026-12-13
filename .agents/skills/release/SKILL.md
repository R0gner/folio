---
name: release
description: "Cut a Folio release vX.Y.Z: release notes in the standard format, version bump PR, Max's OK, GitHub release from Max's machine, image and Pages follow-up."
disable-model-invocation: true
---

# Releasing Folio

The standard for ~90 % of releases. A release that doesn't fit (hotfix, pure infra, breaking change) may drop or add sections; keep the title line and `Deployment`.

## Release notes format

English, short, user's point of view: what someone can now do or see, not which files changed. Derived from v0.2.8 – v0.2.10.

**Release title:** `Folio vX.Y.Z — <Highlight 1>, <Highlight 2> & <Highlight 3>` (2–3 highlights, most important first; the same phrase goes into `docs/roadmap.md`).

**Body:**

```markdown
## What's New in vX.Y.Z

### <Area>
- **<Feature in a few words>:** what it does for the user, one or two sentences.
- Small item in plain text, no bold.

### <Area>
- ...

### Fixes
- What no longer goes wrong, said as the user notices it.

### Deployment
- Images: `ghcr.io/r0gner/folio:X.Y.Z`, `X.Y`, `latest`.
```

Rules:
- **Areas** are named after the app's own sections or a clear theme, ordered by importance. Reuse names where they fit: `Agents & API`, `Analysis`, `Allocation`, `Security page`, `Quotes & Alerts`, `Import & Onboarding`, `Navigation & UI`, `Log`, `Performance`, `CI & Repository`, `Docs`. Usually 2–5 areas.
- `Fixes` and `Deployment` always come last, in that order. Leave out `Fixes` if there are none.
- Bold lead only for real features; small items stay plain. No PR numbers, no internal ids, no "agent-style" explanations. Numbers only when they mean something to a user (e.g. "0.4 s instead of 9 s", "35 MCP tools").
- Name breaking changes or required manual steps (new env var, migration) first, in a `### Before you update` section.
- Collect content from the merged PRs since the last tag: `git log --oneline vPREV..main` and the PR descriptions. Group by area, not by PR.

## Release checklist

Releases happen **only after Max has tested the build and said OK**. Until then everything on `main` is a dev state (deployed to the homelab as `:edge` / local build for him to try). Never announce "vX.Y.Z is live" without his sign-off.

1. **Prepare (any session):** draft title + notes in the format above. Check that `docs/pp-compat/matrix.yaml` rows changed since the last tag carry `since: X.Y.Z` (feature PRs should already have set them; fix stragglers).
2. **Version bump PR** (`main` is PR-only): title `chore(release): vX.Y.Z`, changing
   - `backend/src/main/java/dev/folio/service/FolioConfig.java` → `VERSION = "X.Y.Z"`
   - `docs/roadmap.md` → one line under the current minor: `- **<Highlights> (\`vX.Y.Z\`):** <one-sentence summary>.`
   - minor releases (X.Y.0) only: refresh README images with `node frontend/scripts/screenshots.mjs --url <disposable instance>`.
   Merge when CI is green.
3. **Max's OK:** show him the notes. Wait for his explicit go for the release.
4. **Create the GitHub release** from Max's machine (Remote Control session on the Minisforum or Max by hand). Cloud sessions get 403, and a release made with a workflow's `GITHUB_TOKEN` does not trigger `image.yml`.
   ```sh
   gh release create vX.Y.Z --target main --title "Folio vX.Y.Z — ..." --notes-file notes.md
   ```
5. **Check the follow-ups:**
   - `image.yml` ran for the release and pushed `ghcr.io/r0gner/folio:X.Y.Z`, `X.Y`, `latest` (`docker pull ghcr.io/r0gner/folio:X.Y.Z`).
   - The compat chart gets a point per release tag, but `pages.yml` only runs on pushes to `main`: start it once with `gh workflow run pages.yml` so the new point appears now.
   - Deploy the release image to the homelab if it is not already running that commit.
