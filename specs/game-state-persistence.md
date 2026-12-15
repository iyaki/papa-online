# Game State Persistence

Status: Implemented

## Overview

### Purpose

Every deploy (`docker-compose up -d`) replaces the container and loses all in-progress games:
`rooms` and `playerSessions` are plain in-memory objects with no volume. Players mid-game see
their match disappear on every rollout. This change makes in-progress games survive a **graceful
restart** of the Node process, with zero runtime cost while the server is running.

### Goals

- In-progress games (`rooms`) and player sessions (`playerSessions`) survive a clean shutdown
  (SIGTERM/SIGINT) and are restored on the next boot.
- Restored rooms keep expiring: cleanup timers are re-armed per room after a restore, so a room
  with stale `lastActivity` is deleted immediately and others expire after 3 days as usual.
- A client tab that reconnects after the restart resumes its game with the correct turn.
- Zero disk I/O while the server runs (no periodic or per-mutation snapshots).

### Non-Goals

- Surviving crashes, OOM kills, `docker kill` or `kill -9` (SIGKILL runs no handler; the
  snapshot is consumed at boot, so a crash-restart starts clean — same behaviour as today).
- A shared store for multi-instance deployments (horizontal scaling).
- A database or Redis.
- Periodic or per-mutation snapshots.
- Signing or encrypting session tokens.
- Socket.IO connection state recovery (it lives in server memory; it does not survive a restart).

### Scope

- `server/server.js` — snapshot save/restore and signal handlers.
- `client/main.js` — re-sync on socket reconnect.
- `docker-compose.yml` — bind mount + `STATE_FILE` env var.
- `.gitignore`, `.dockerignore` — keep the snapshot out of repo and image.
- `DEPLOYMENT.md` — operator note.
- `server/server.integration.test.js`, `tests/e2e/reconnect.spec.js` — tests.

## Architecture

### Module/package layout (tree format)

```text
.
├── server/
│   └── server.js          # saveState/loadState + SIGINT/SIGTERM handlers (require.main only)
├── client/
│   └── main.js            # socket.on('connect'): re-sync when game is open
├── docker-compose.yml     # volumes: ./data:/app/data, STATE_FILE=/app/data/state.json
└── data/                  # state.json at rest (gitignored, host bind mount)
```

### Component diagram (ASCII)

```text
            SIGTERM/SIGINT                     next boot
  Node process ──────────────▶ data/state.json ──────────────▶ Node process
  (rooms, playerSessions)      atomic tmp+rename      read → Object.assign in place
  running: no disk I/O         on shutdown            → re-arm cleanup → delete file
       ▲
       │ socket.io (existing reconnect + request_game_sync)
       ▼
  open browser tabs: new socket id → client re-syncs → resumes turn
```

### Data flow summary

- **Shutdown**: handler writes `{ rooms, playerSessions }` as JSON to `<STATE_FILE>.tmp` and
  renames it atomically, then exits 0.
- **Boot**: if the file exists, parse it, fill `rooms` and `playerSessions` **in place** (they
  are exported by reference; never reassign), call `scheduleCleanup` per restored room, then
  delete the file.
- **Reconnect**: the existing `connection` handler re-attaches a player by token (updates
  `player.id`, remaps `currentTurn`); the client, on `connect`, updates `game.myPlayerId` and
  emits `request_game_sync`; the existing `game_sync` handler repaints board and turn.

## Data model

### Core Entities

The snapshot file is a JSON document mirroring the in-memory state verbatim:

```text
{ "rooms": { "<roomCode>": Room }, "playerSessions": { "<token>": Session } }

Room   = { players: [{ id, username, token }], numbers, lines, currentNumber,
           currentTurn, lastActivity, winner?, loser?, rematchRequestedBy? }
Session = { username, rooms: string[], pushSubscription? }
```

`id` fields hold socket ids at snapshot time; they are stale on restore and get replaced by the
existing token re-attach logic when each player reconnects. `setTimeout` handles are not
serializable and are not part of the snapshot.

### Relationships

- `Session.rooms` references room codes in `rooms`; the join/re-attach path already tolerates
  missing entries, and cleanup timers remove dangling ones.
- One session per token (the client's `localStorage` token), unchanged from
  [sessions-and-reconnection](./sessions-and-reconnection.md).

### Persistence Notes

- Single file, not a schema: the server is the only writer, a graceful shutdown the only write.
- Write is atomic (`<file>.tmp` + `rename`) so a mid-write kill never leaves a corrupt file
  behind as a valid snapshot (rename is atomic on the same filesystem).
- The file is read once and deleted at boot: it only ever holds what the previous graceful
  shutdown saved, so a crash-restart cannot resurrect abandoned rooms.

## Workflows

1. **Graceful restart (happy path)**: players are mid-game → `docker stop`/`up -d` sends
   SIGTERM → server writes snapshot → exits 0 → container replaced → new boot reads snapshot,
   restores rooms/sessions, re-arms cleanup, deletes file → open tabs' Socket.IO clients
   reconnect → each connection re-attaches by token → each client re-syncs via
   `request_game_sync` → game continues with the correct turn.
2. **First boot / file absent**: no file → start empty (identical to today).
3. **Unreadable file**: parse error → log the reason, start empty, delete the file.
4. **Crash / OOM / `docker kill`**: no handler runs → no file → next boot starts empty, exactly
   as today.
5. **Stale socket ids**: restored rooms reference dead socket ids; each reconnecting player's
   `connection` handler replaces them (already implemented for mid-game reconnects).
6. **Client reconnect while server was down**: whatever the client emitted offline is buffered
   by Socket.IO and replayed on reconnect; a buffered `submit_move` is accepted or rejected by
   the server's turn gating, exactly as for a laggy live client.

## APIs

No new endpoints or socket events. Reuses the existing `request_game_sync` /
`game_sync` pair. New module exports from `server/server.js`: `saveState(file?)`,
`loadState(file?)` (default to `STATE_FILE`).

## Client SDK Design

In `socket.on('connect')` (fires on first connect and on every reconnect): if a game is open,
update `game.myPlayerId` to the new socket id and emit `request_game_sync` for
`game.roomCode`. On the first connect `game` is undefined, so behaviour is unchanged.
Idempotency: `updateStats` is keyed by room code and the tutorial only shows once, so a
re-sync after reconnect is side-effect free.

## Configuration

| Variable | Default | Meaning |
|----------|---------|---------|
| `STATE_FILE` | unset (persistence disabled) | Path of the snapshot file. `docker-compose.yml` sets `/app/data/state.json` with a `./data:/app/data` bind mount. |

## Permissions

No roles or access matrix change. Room membership stays token-based (existing
`sessions-and-reconnection` semantics).

## Security Considerations

- The snapshot contains session tokens (the credential to a seat), usernames and push
  subscriptions. It lives on the VPS disk under `./data`, outside the repo (`.gitignore`) and
  outside the image (`.dockerignore`).
- No validation is added at restore: the file is written by the same code that reads it, on the
  same host. A corrupt file is discarded, not partially applied.

## Dependencies

None new (`node:fs` only).

## Open Questions / Risks

- A crash loses everything since the last graceful state — accepted for this PoC. If it ever
  matters, the upgrade path is a `setInterval` writer (30 s, `.unref()`, write only when the
  JSON changed) plus removing the delete-on-load.
- The first deploy of this change cannot preserve the games running at that moment (the old
  image has no SIGTERM handler); the guarantee holds from the following deploy on.
- A `submit_move` buffered during the downtime is replayed on reconnect; the server accepts or
  rejects it by turn, same as a laggy live client.

## Verifications

Each item maps to a named test:

1. `saveState then loadState restores rooms and sessions in place and consumes the file` —
   round-trip through explicit file paths, `rooms`/`playerSessions` filled in place, file
   deleted after load (`server/server.integration.test.js`).
2. `loadState ignores a missing or unreadable state file` — missing file is a no-op; corrupt
   JSON does not throw and the file is consumed (`server/server.integration.test.js`).
3. `games survive a SIGTERM restart` — child process started with `STATE_FILE`, room created,
   SIGTERM (exit 0, snapshot on disk), second life re-attaches by token, `my_games_list`
   returns the room, `submit_move` is accepted (`server/server.integration.test.js`).
4. `a reconnecting player keeps their turn` — Playwright e2e: disconnect/connect the losing
   side's socket (the restart analogue), turn returns via `my-turn` class, play continues
   (`tests/e2e/reconnect.spec.js`).
5. `npm run verify` green (server suite + full e2e).

## Appendices

- **Compatibility**: `STATE_FILE` unset keeps today's behaviour byte-for-byte (tests that
  `require('./server')` never touch disk; save/load and signal handlers only register under
  `require.main === module`).
- **Docker**: the container runs as root (no `USER` in the Dockerfile), so it can create the
  bind mount directory on the host.
- **Future**: periodic snapshots for crash tolerance; shared store (Redis/SQLite) only if the
  deployment ever scales horizontally.
