# Critical UX Fixes (board geometry, share, join, input, overlays, loss reason)

Status: Implemented

## Overview

### Purpose

A UX review of the running app on 2026-12-16 (`.unslop-anything/visits/2026-12-16-1200-app.md`)
found six defects that break or mislead the two top tasks (create a room and
invite; join with a code). Each was reproduced in headless Chromium:

1. The board squashes whenever the viewport is shorter than about 790 px
   (landscape phone: 211x107, ratio 1.97; 200% zoom of a 1280x800 window: ratio
   1.45; expected 0.75), because `.canvas-container` is a shrinking flex item.
2. The share button's clipboard fallback destroys its own icon: it saves
   `innerText` (empty for an SVG-only button) and restores that empty string.
3. Joining a room is optimistic: a wrong or full-room code leaves the player on
   a game screen for a room that does not exist, after a system `alert()`.
4. The board only listens to `mouse*` and `touch*` events, and neither the
   board nor the turn status is exposed to assistive technology.
5. Several controls show no focus indicator (`outline: none`), and the two
   modal overlays (first-game tutorial, game over) do not take focus, ignore
   Escape, and leave the covered controls reachable by Tab.
6. Every losing move that touches a wrong number is reported as "Cruzó una
   línea", because both collisions share one boolean.
7. (Found while verifying R4.) `doLinesIntersect` in `client/collision.js`
   reports two disjoint, nearly collinear segments as crossing. Its general
   case compares orientations after snapping any `|cross| < 0.001` to `0`, so a
   `0` next to a non-zero counts as "opposite sides". Integer-rounded mouse
   coordinates hid it; Pointer Events deliver fractional coordinates whose
   float32 noise lands right on that threshold, and a perfectly straight drag
   on an empty board then loses with "Cruzaste una línea" (measured: 12 of 24
   straight drags on the migrated code, 0 of 24 on the committed code).

### Goals

- G1 — The board keeps its 600:800 ratio on every viewport; the screen scrolls
  instead of squashing the board.
- G2 — The share control keeps its icon in every code path and announces the
  copy result in a live region.
- G3 — A player only enters a game after the server confirms the join; join
  errors show inline in the lobby, keep the typed code and focus the field.
- G4 — Board input uses Pointer Events (mouse, touch, pen, one code path); the
  canvas has an accessible name that tracks the game state; the turn status is
  a live region.
- G5 — Every interactive control shows a visible focus ring; the tutorial and
  game-over overlays behave as modal dialogs (focus in, background inert,
  Escape where meaningful, focus restored on close).
- G6 — A loss names its true cause: a crossed line or the forbidden number
  touched.
- G7 — A straight stroke is never judged to cross itself or another line it
  does not touch, at any float noise level; real crossings and real touches
  are still detected.

### Non-Goals

- A keyboard or screen-reader way to _make_ a move (tap-tap, arrow keys). It
  adds an input mode to the primary control and needs a design decision; the
  review lists it under "Ask first".
- Offline/disconnect states, replacing `alert()` validation, contrast fixes,
  dark theme, copy and register changes, dead CSS removal, reduced-motion (all
  Noticeable/Minor in the review).
- Server changes. The server already relays `reason` verbatim and already
  answers `room_joined` / `error`.
- Changing the committed or in-progress `--board-max-width` width rules in
  `client/style.css`; this change adds to them.

### Scope

Included: `client/style.css`, `client/index.html`, `client/main.js`,
`client/game.js`, `client/collision.js` (R7 only), one new module
`client/modal-focus.js`, Playwright specs, and
the sections of existing specs/docs that describe the changed behaviour
(listed in Appendices). Excluded: everything under Non-Goals.

## Architecture

### Module/package layout (tree format)

```
papa-online/
├── client/
│   ├── style.css          # .canvas-container flex-shrink: 0; global :focus-visible
│   │                      # ring; #lobby-error and .share-feedback styles
│   ├── index.html         # canvas role/label; #current-player-display role=status;
│   │                      # #share-feedback; #lobby-error; role=dialog on overlays
│   ├── main.js            # share handler; join flow (no optimistic entry);
│   │                      # error routing; registers the two dialogs
│   ├── game.js            # Pointer Events; findCollision(); crash(); canvas label
│   └── modal-focus.js     # NEW: modal behaviour for an overlay element
└── tests/e2e/
    ├── board-layout.spec.js
    ├── share.spec.js
    ├── join-errors.spec.js
    ├── accessibility.spec.js
    └── loss-reason.spec.js
```

### Component diagram (ASCII)

```
 pointer (mouse/touch/pen)            socket.io
        │                                │
        ▼                                ▼
  canvas#game-canvas ──► Game.handlePointer* ──► checkCollisions ──► crash(hit)
        ▲                        │                                      │
        │ aria-label (updateTurn)│ submit_move                          │ game_over{reason}
        │                        ▼                                      ▼
  #current-player-display   server (unchanged)  ◄───────────────────────┘
  role=status                    │ room_joined | error | game_over{reason, loser}
                                 ▼
                        main.js: enterGame | #lobby-error | gameOver(msg)

  #tutorial-overlay ┐  class "hidden" toggled by existing code
  #game-over-screen ┴─► modal-focus.js (MutationObserver) → focus, inert, Escape, restore
```

### Data flow summary

No new events or payloads. `game_over.reason` changes from a fixed
`"Cruzó una línea"` to one of two strings (R6). `join_room` now enters the
game screen only on `room_joined`.

## Data model

### Core Entities

No new persisted entities. One new client-side value:

```js
// Return value of Game.checkCollisions(path); null when the path is clean.
// { type: 'line' } | { type: 'number', value: number }
```

### Relationships

`reason` is the string the losing client sends in `game_over` (see the
game-end spec); the server stores nothing from it and broadcasts it unchanged.

### Persistence Notes

None.

## Workflows

### W1 — Board geometry (R1)

`.canvas-container` gets `flex-shrink: 0`. With the existing width cap
(`--board-max-width`) and `aspect-ratio: 600 / 800`, the box is always 3:4;
when the viewport is shorter than the board, `.screen` (already
`overflow-y: auto`) scrolls.

### W2 — Share (R2)

1. Tap `#share-btn`. With `navigator.share`, the OS sheet opens (unchanged).
2. Otherwise copy `…/?room=<code>` with `navigator.clipboard.writeText`.
    - Success: `#share-feedback` (a `role="status"` element next to the
      button) reads "¡Copiado!" for 2 s, then empties.
    - Missing API (insecure context) or rejection: it reads "No se pudo copiar
      el link" for 2 s.
3. The button's children are never touched: icon and box size are identical
   before, during and after.

### W3 — Join (R3)

1. `#join-room-btn` validates as today, stores the username and emits
   `join_room`. It does **not** call `enterGame`, and it does **not** clear
   `#room-code-input`.
2. `room_joined` → `enterGame(roomCode)`, clear `#room-code-input` and
   `#lobby-error` (the existing handler; the code clearing moves here).
3. `error` while `#lobby-screen` is visible → show the message in
   `#lobby-error` (`role="alert"`), set `aria-invalid="true"` on
   `#room-code-input`, keep its value, focus it.
4. `#lobby-error` and `aria-invalid` clear on the next input in the code field
   and on the next join attempt.
5. `error` while the lobby is hidden keeps the existing `alert()`.
6. The `?room=` auto-join path emits `join_room` as today and now gets the same
   inline error.

### W4 — Pointer input (R4)

1. `pointerdown` on the canvas (primary pointer; for mouse, button 0 only):
   same start logic as today; on a started stroke call
   `canvas.setPointerCapture(pointerId)`.
2. `pointermove` on the canvas extends the stroke (same 5 px throttle, same
   auto-complete and collision logic).
3. `pointerup` on the canvas = old `mouseup`/`touchend`: finish if near the
   target, else discard.
4. `pointercancel` discards the stroke without emitting anything.
5. The `mousedown`, `mousemove`, `mouseup`, `touchstart`, `touchmove`,
   `touchend` listeners and the `{clientX, clientY}` shim are removed.
6. The canvas is `role="img"` with an `aria-label` set at load and rewritten in
   `updateTurn`: "Tablero de juego. Siguiente número: N. <Tu turno | Turno del
   oponente>. Se juega arrastrando con el puntero." `#current-player-display`
   gets `role="status"` so each turn change is announced.

### W5 — Overlays as modal dialogs (R5)

`client/modal-focus.js` exports `makeModal(element, { onEscape })`. It
observes the element's `class` attribute. The overlays keep using the existing
`hidden` class; nothing that shows or hides them changes.

- **Open** (`hidden` removed): remember `document.activeElement`; set `inert`
  on every sibling of `element` and of each of its ancestors up to `<body>`
  (reference-counted, so two open overlays do not release each other); focus
  the element's `[data-autofocus]` heading (`tabindex="-1"`) so a screen reader
  reads the title first.
- **While open**: Escape calls `onEscape` if given. Tab cannot leave: the rest
  of the page is inert.
- **Close** (`hidden` added): release the inert marks this overlay set; focus
  the remembered element if it is still rendered, otherwise the first
  focusable control of the first visible `.screen`.

| Overlay             | `onEscape`                                            | Heading autofocus              |
| ------------------- | ----------------------------------------------------- | ------------------------------ |
| `#tutorial-overlay` | click `#tutorial-dismiss-btn`                         | its `<h2>` ("¿Cómo se juega?") |
| `#game-over-screen` | none: Escape is ignored (the result needs a decision) | `#game-over-message`           |

Markup: both overlays get `role="dialog"`, `aria-modal="true"` and
`aria-labelledby` pointing at the heading.

Focus ring: one rule, `:focus-visible { outline: 3px solid var(--accent-color);
outline-offset: 2px }`, for links, buttons, inputs, selects, textareas,
summaries and `[tabindex]`; the three `outline: none` declarations on inputs
and the point-count select are removed.

### W7 — Orientation tolerance (R7)

In `doLinesIntersect`, the general case ("the segments cross") applies only
when all four orientations are non-zero (`o1`..`o4` ∈ {1, 2}) and differ in
both pairs. A zero orientation (a point within the `0.001` tolerance of the
other segment's line) is handled only by the existing collinear special cases,
which already require the point to lie inside the other segment's bounding box.
Effects: disjoint near-collinear segments are never "crossing"; a segment
whose endpoint lies on the other segment, and overlapping collinear segments,
are still collisions; two segments that only share an endpoint are not a
collision (as `specs/overlap-detection.md` R4 already states; the primitive used
to return `true` there and rely on the safe zone around the start number to
cancel it, which stays in place).

### W6 — Loss reason (R6)

`checkCollisions(path)` returns `null`, `{ type: 'line' }` or
`{ type: 'number', value }` (first hit wins, in the current order: lines, self,
number). A new `crash(hit)` method is the single place that emits `game_over`
and ends the local game; the three duplicated blocks call it.

| Hit    | `reason` emitted                                | Loser's message (local and echoed)                         |
| ------ | ----------------------------------------------- | ---------------------------------------------------------- |
| line   | `Cruzaste una línea.`                           | `¡Perdiste! Cruzaste una línea.`                           |
| number | `Tocaste el número N, que no era el siguiente.` | `¡Perdiste! Tocaste el número N, que no era el siguiente.` |

The winner's message is unchanged ("¡Ganaste! El oponente perdió.").

## APIs

No endpoint or event is added. `game_over.reason` takes the two strings above
(the server relays any string; unchanged).

## Client SDK Design

No public API. New: `makeModal(element, { onEscape })` in
`client/modal-focus.js`; `Game.crash(hit)`; `Game.handlePointerDown/Move/Up/Cancel`
replace `handleMouseDown/Move/Up`.

## Configuration

None.

## Permissions

None.

## Security Considerations

- `#lobby-error` and `#share-feedback` are written with `textContent`, never
  `innerHTML` (the server `error.message` is a string the client displays).
- `reason` is generated client-side from a number and fixed text; the server
  never interprets it.

## Dependencies

None added. Uses platform APIs: Pointer Events, `setPointerCapture`, the
`inert` attribute, `MutationObserver`.

## Open Questions / Risks

- **Escape on game over** is ignored on purpose; a player who wants to see the
  final board cannot dismiss the card. Recorded as a follow-up, not a defect of
  this change.
- **Focus fallback** when the opener is gone (the tutorial opens after the
  create button disappears) lands on the first focusable control of the visible
  screen (the home button on the game screen).
- **Two overlays open at once** (a tutorial still open when the rival crashes)
  is handled by the reference-counted inert marks, but which card is visually
  on top is decided by existing z-index rules and is not changed here.
- **`inert` support**: Chrome 102+, Safari 15.5+, Firefox 112+. Older
  browsers keep working but lose the Tab containment [INFERENCE: not run on
those browsers].
- Real touch devices and screen readers are not covered by automation: touch
  is exercised through CDP touch events in Chromium, and screen-reader output
  is asserted through roles, names and live regions only.

## Verifications

1. `tests/e2e/board-layout.spec.js` — "keeps the 3:4 board ratio on a landscape
   phone" (812x375), "…on a 200% zoomed window" (640x400) and "…on a short
   desktop window" (1280x450): canvas box ratio within 0.05 of 0.75. Fails
   today (about 1.31, 1.4 and 0.89; a 1280x600 window measures 0.78 and is not
   squashed enough to pin).
2. `tests/e2e/share.spec.js` — "copy fallback keeps the icon and announces the
   copy" (icon present before, during, after; button box unchanged;
   `#share-feedback` reads "¡Copiado!" then empties) and "failed copy is
   announced".
3. `tests/e2e/join-errors.spec.js` — "unknown room code keeps the player in
   the lobby" (lobby visible, game screen hidden, `#lobby-error` shows the
   server message, code retained and focused, `aria-invalid`) and "full room
   keeps the third player in the lobby".
4. `tests/e2e/accessibility.spec.js` — "exposes the board and the turn status"
   (canvas `role=img` with a label containing the next number; status role),
   and "a touch drag plays a move" (CDP touch drag 1 → 2 submits the move and
   passes the turn).
5. `tests/e2e/accessibility.spec.js` — "form controls show a focus ring",
   "tutorial is a modal dialog" (focus on heading, background inert, Tab stays
   inside, Escape dismisses, focus returns to the screen) and "game over is a
   modal dialog" (focus in the card, background inert, Escape ignored).
6. `tests/e2e/loss-reason.spec.js` — "touching a wrong number names it" and
   "crossing a line says so", on a board the test installs through
   `window.game` so geometry is deterministic.
7. `tests/e2e/collision.spec.js` — imports the shipped `collision.js` in the
   page and asserts: nearly straight strokes with float32-sized noise never
   self-intersect (400 seeded strokes), a real X crossing is still detected, an
   endpoint lying on another segment is still detected, overlapping collinear
   segments are still detected, collinear disjoint and parallel segments are
   not collisions, and a bare shared endpoint is not a collision. Fails today
   on the noise assertion and on the shared endpoint.
8. Existing suites still pass: `npm run verify` (server Jest + all Playwright
   specs, including `win`, `rematch`, `auto-complete`, `onboarding`,
   `reconnect`), and `npm run lint` is clean.

## Appendices

### Compatibility notes

- Pointer Events replace mouse and touch listeners with the same behaviour;
  `touch-action: none` on `.canvas-container` already stops the browser from
  scrolling during a drag.
- The server is untouched, so old and new clients interoperate: a new client
  receiving `reason` strings from an old client simply shows them.

### Documentation updated in the same change

`specs/game-end.md`, `specs/overlap-detection.md` (also R4: the orientation
rule),
`specs/turn-based-gameplay.md`, `specs/auto-complete-stroke.md` (loss reason and
handler names), `specs/room-lifecycle.md` (join is no longer optimistic),
`specs/player-onboarding.md` (tutorial as a dialog), `docs/USE_CASES.md`
(share feedback, join error), `specs/README.md` (index entry), `README.md`
(file tree).

### Future considerations

- Keyboard / screen-reader move input (review "Ask first").
- Connection states and inline validation instead of `alert()`.
