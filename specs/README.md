# Specs

Spec-driven development (SDD) for papa-online. Every change beyond a one-line
fix or dependency bump starts here, as a spec, before any implementation code.
For the player-facing steps of each feature as they work today (as opposed to
the intended behaviour recorded here), see [`USE_CASES.md`](../docs/USE_CASES.md).

## Workflow

Specs are authored with the `spec-creator` skill from
[iyaki/specralph](https://github.com/iyaki/specralph), installed with Vercel's
skills CLI (see `skills-lock.json`; refresh with `npx skills update`). The
skill lives at `.agents/skills/spec-creator/`, symlinked into `.omp/skills/`
and `.claude/skills/` for agent discovery.

1. Author `specs/<change-name>.md` by invoking the `spec-creator` skill
   and following `.agents/skills/spec-creator/SPEC_TEMPLATE.md`: Overview
   (purpose, goals, non-goals, scope), architecture, data model, workflows,
   and an explicit `Verifications` section whose items map to named tests.
2. Set `Status: Proposed` and get the spec approved before implementing.
3. Implement test-first: the failing tests for the spec's Verifications are
   written before the implementation code.
4. Flip `Status: Implemented` when `npm run verify` is green and every
   Verifications item lists a passing test.
5. If scope shifts mid-change, update the spec first — the spec is the source
   of truth until the change is merged.

## Feature specs

Backfilled specs documenting existing behaviour (retrospective, all
spec-creator compliant; untested behaviours are listed in each spec's
Open Questions / Risks section):

- [`sessions-and-reconnection.md`](./sessions-and-reconnection.md) — token identity, player sessions, my-games list, reconnect re-attachment
- [`room-lifecycle.md`](./room-lifecycle.md) — create/join/rejoin, point counts, surrender, empty-room and inactivity cleanup
- [`turn-based-gameplay.md`](./turn-based-gameplay.md) — submit_move gating, move_made, game_sync, client drawing
- [`overlap-detection.md`](./overlap-detection.md) — number placement, line-crossing geometry, collision
- [`game-end.md`](./game-end.md) — game_over, winner/loser, local stats, disconnect semantics
- [`rematch.md`](./rematch.md) — request/accept/reject, game restart, lobby status
- [`auto-complete-stroke.md`](./auto-complete-stroke.md) — stroke ends automatically when it reaches the target number (fixes #15)
- [`player-onboarding.md`](./player-onboarding.md) — one-time first-game tutorial overlay, invite hint until the rival joins, expanded help screen with diagram, labelled two-player lobby
- [`app-versioning.md`](./app-versioning.md) — deploy version identity (git SHA via Docker build args), `GET /api/version`, server-rendered lobby version line, versioned asset URLs `/v/<version>/…` for cache correctness behind Cloudflare
- [`seo-aeo-discoverability.md`](./seo-aeo-discoverability.md) — meta description, canonical, WebApplication + FAQPage JSON-LD, robots.txt and sitemap.xml for search/answer-engine discoverability
- [`pwa-push-notifications.md`](./pwa-push-notifications.md) — installable PWA (manifest + icons), SW-based notifications, optional Web Push with VAPID for absent players
- [`critical-ux-fixes.md`](./critical-ux-fixes.md) — board keeps its ratio on short viewports, share feedback keeps its icon, joining waits for the server (inline errors), Pointer Events with an accessible board and turn status, focus ring and modal tutorial/game-over dialogs, loss reason names the line or the number, and the collinear false-positive fix in `collision.js`
- [`game-state-persistence.md`](./game-state-persistence.md) — in-progress games survive a graceful restart (SIGTERM/SIGINT JSON snapshot on a bind mount); client re-syncs on reconnect

When a new spec is complete, add it to this list (the `spec-creator` skill
requires this too).

## Lifecycle

Specs live in git alongside the change and are kept after merge as the
per-change record of what was done and which tests prove it.

Architecture-level decisions (frameworks, structure, process) are recorded
separately as ADRs in `docs/adr/` — a spec says what changed, an ADR says why
the codebase is shaped the way it is.
