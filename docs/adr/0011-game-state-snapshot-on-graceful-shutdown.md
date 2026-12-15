# 11. Game state snapshot on graceful shutdown

Date: 2026-12-15

## Status

Accepted

## Context

ADR 3 accepted that all game state lives in server memory: a server restart
loses all rooms and sessions. With regular deploys (`docker-compose up -d`
sends SIGTERM and replaces the container), every rollout kills in-progress
games mid-play.

## Decision

On graceful shutdown (SIGTERM/SIGINT), serialize `rooms` and `playerSessions`
to a single JSON file at `STATE_FILE` (opt-in via env; `docker-compose.yml`
points it at a bind mount, `./data:/app/data`), written atomically
(`tmp` file + rename). On boot, if the file exists, restore both objects in
place (they are exported by reference), re-arm the per-room cleanup timers,
and delete the file.

Alternatives considered:

- Redis or SQLite: a second process or a new dependency for a few KB written
  once per deploy.
- Periodic or per-mutation snapshots: disk writes in the hot path, for a PoC
  whose target is the deploy restart.
- Socket.IO connection state recovery: it lives in server memory and does not
  survive a process restart.

There are no writes while the server runs; crashes still lose everything (the
snapshot is consumed at boot).

## Consequences

- A graceful restart preserves in-progress games; open tabs reconnect,
  re-attach by token and re-sync via `request_game_sync` on their own.
- Crashes, OOM kills and `docker kill` lose everything, exactly as before; the
  file is deleted on load so a crash-restart cannot resurrect abandoned rooms.
- The snapshot holds session tokens and push subscriptions; it stays on the
  host disk, out of the repo (`.gitignore`) and out of the image
  (`.dockerignore`).
- Horizontal scaling still needs a shared store; unchanged from ADR 3.
