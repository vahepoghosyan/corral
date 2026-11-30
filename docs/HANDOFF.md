# Corral: project context and decisions

This file carries over the planning done before the code existed. Read it together with
`CLAUDE.md` (rules) and the requirements document
(`docs/2026_04_18_AI_herders_jam_-_requirements_v4-stages 1.pdf`).

## What we are building

Corral is the entry for the AI Herders Jam: a classic web chat (rooms, personal messages,
contacts, attachments, moderation, presence). It should feel like an old-school web chat,
not a social network. The submission is a public GitHub repo that must run with
`docker compose up` from the repo root.

Requirement sections are referenced in code comments as e.g. (2.4.8).

## Scale target

- The spec says 300 concurrent users. **Our target is 5,000**, reached by adding app
  replicas, not by rewriting.
- Built so it can scale out from day one, deployed as one replica at first. Going from
  1 to N replicas must only need `docker compose up --scale app=N`.
- At 5,000 users the bottleneck is fan-out (presence, messages) and DB queries, not the
  number of sockets.

## Decisions (and why)

| Area | Decision | Reason |
|---|---|---|
| Backend | **NestJS** (Express adapter) + TypeScript | Built-in structure keeps ~15 feature areas consistent; **guards work for both HTTP and WebSocket**, so permission rules are written once |
| Real time | Socket.IO, **websocket-only transport** + `@socket.io/redis-adapter` | Cross-replica fan-out; no sticky sessions needed at the load balancer |
| Database | PostgreSQL 16 + **Drizzle** ORM | Plain TS, SQL migrations generated without a live DB, committed in `apps/api/drizzle/` |
| Shared state | **Redis**: socket adapter, presence, session cache, BullMQ | No user state in process memory, so replicas are interchangeable |
| Jobs | BullMQ (`maintenance`, `mail` queues) | File deletion, emails and cleanups run outside requests; every replica runs workers |
| Files | `FileStorage` interface, local file-system implementation on a volume shared by all replicas | Spec requires local FS; can be swapped for S3/MinIO later |
| Frontend | React 19 + Vite SPA (not Next.js) | No SSR needed; simpler websockets and compose. Planned: TanStack Query, Zustand, **react-virtuoso** for the message list (reverse infinite scroll, stick-to-bottom) |
| Proxy | nginx: serves the web build, proxies `/api` and `/socket.io`, resolves `app` dynamically so scaled replicas are picked up | Single entry point at :8080 |
| Email | Mailpit in compose | Password-reset links without a real mail server (inbox at :8025) |
| Passwords | argon2id (`@node-rs/argon2`) | |
| Name | **Corral** (packages `@corral/shared`, `@corral/api`, `@corral/web`) | |

## Core design

1. **One chat model.** Rooms and personal dialogs are both rows in `chats`
   (`type = room | direct`), with `chat_members(role, last_read_message_id, unread_count)`.
   Messages, attachments, replies, edits and unread counts work the same for both. A direct
   chat has exactly two members and no admins; `direct_key = "<smallerId>:<largerId>"`.
2. **Sessions in a database table**, not JWTs. The httpOnly cookie holds a random token;
   only its hash is stored, together with user agent, IP and last seen time. This gives the
   active-sessions screen, sign-out of the current browser only, and persistent login.
   Session lookups are cached in Redis.
3. **One permission policy** (`ChatPolicy` + guards in the chats module), used by REST
   controllers and socket handlers alike: read, post, moderate, download.
4. **Presence.** Each tab reports `active`/`idle` on change (idle after 60 s without input).
   Per-socket state lives in Redis with a TTL heartbeat, keyed per replica, so a crashed
   replica's sockets expire. User status = any tab active → online; all idle → afk; no
   sockets → offline. Changes are pushed in **batches (~500 ms)**. Friends' presence always
   goes to everyone; room-member presence only to clients that currently have that room open.
5. **Messages.** Validate permissions → persist → emit to `chat:<id>` once (never loop over
   members). The client sends a `clientId` to match the ack. Offline users need nothing
   special: unread counters + history on next load.
6. **History** uses keyset pagination on index `(chat_id, id)`: `id < before ORDER BY id DESC`.
7. **Unread counters** are stored per member (incremented on new message, reset on read).
   No `COUNT(*)` per chat on page load.
8. **Deletes** cascade through foreign keys (room → members, bans, invitations, messages,
   attachments; user → owned rooms). Files on disk are removed by a `delete-files` job after commit.
9. **Downloads** go through an authorized endpoint that checks current membership. No static
   file serving.

## Stages

- **Stage 0 – skeleton: done.** Monorepo, compose (nginx, app, migrate, postgres, redis,
  mailpit), full DB schema + migration, shared types and socket event contract, seed data,
  empty feature modules, smoke-test page (health, ping, broadcast).
  - Verified outside Docker: migrate + seed (safe to re-run), health, a broadcast across
    two API instances through Redis, a BullMQ job.
  - **Not yet verified: `docker compose up` itself** (images couldn't be pulled in the
    environment where the skeleton was built). Run it first and fix anything that comes up.
  - `docker compose up --build` verified. Fixed: `app` and `migrate` both built the same image
    tag in parallel and collided at export; now only `app` builds and `migrate` reuses the image.
- **Stage 1 – done.** Auth (register, sign in/out, "keep me signed in", password reset via
  Mailpit, password change), sessions (list, revoke one / all others, handshake auth from the
  cookie), messages (send with ack, replies, keyset history, unread counters, read cursor),
  presence across tabs and replicas, minimal unstyled UI. `system:broadcast` removed.
  Decisions made along the way:
  - **"Global chat"** = public rooms: Stage 1 added the catalog (`GET /rooms`) and join
    (`POST /rooms/:id/join`) so anyone can reach #general. Stage 2 added room creation.
  - **Guards:** `SessionGuard` is global (opt out with `@Public()`); `ChatAccessGuard` +
    `@ChatAccess('read' | 'post' | 'join')` wraps `ChatPolicy` for HTTP, sockets call
    `ChatPolicy.assert()`. Non-members get 404 for private rooms and dialogs, 403 for public rooms.
  - **Socket auth** is a Socket.IO middleware in `RealtimeGateway`; it gets a `SocketAuthenticator`
    (implemented by `SessionsService`) so realtime does not depend on feature modules.
    `RealtimeService` (global) lets services emit and revoke sessions.
  - **Sessions:** reset signs out every session, change signs out the others. Cache TTL 5 min,
    deleted on revoke; `last_seen_at` written at most once a minute.
  - **Presence:** Redis hash per user (`socketId → active|idle`) plus a ZSET of per-tab expiry
    times (`socketId → ms`), so it runs on any Redis ≥ 6 (no `HEXPIRE`, which needs 7.4); a Lua
    script prunes expired tabs and recomputes the status atomically so exactly one replica
    publishes each change. A dead replica's users go offline after ~90–120 s (tab TTL + sweep).
  - **Rate limits** in Redis: failed logins (10 / 15 min per IP + email), registration,
    reset requests (3 / hour per email, 10 / hour per IP).
  - **Cleanup:** hourly `purge-expired` job (expired sessions, used/expired reset tokens).
  - **Frontend:** a tiny pushState router, no TanStack Query or Zustand yet (not needed at this
    size). react-virtuoso gotcha: list header and rows must have no CSS margins, or
    stick-to-bottom ends short.
- **Stage 2 – done.** Rooms (create, catalog, private + invitations, join/leave, settings, delete),
  roles and moderation (admins, bans with "banned by", Manage Room modal with the wireframe tabs),
  contacts (friend requests with message, from a room's member list too; unfriend; user-to-user
  ban/unban), personal dialogs, edit (gray "edited") and delete, top menu + accordion sidebar +
  room info panel. Rules are in `ChatPolicy` (`decide` for chat-level actions,
  `assertMemberAction` for actions on another member, `assertCanEdit/Delete`).
  Decisions where the spec is silent (revisit if the jury reads it differently):
  - **Making admins:** owner and admins may promote a member (the spec only lists demotion).
    Admins may demote other admins but only the owner may ban/remove an admin.
  - **Invitations:** any member of a room may invite, public or private. 2.4.9 allows inviting to
    private rooms without forbidding public ones, and the wireframe shows [Invite user] on a
    public room; "only by invitation" (2.4.4) is about how a private room is entered. A
    room-banned user cannot be invited or accept.
  - **Room settings** (name, description, visibility) are owner-only; admins see them read-only.
  - **Personal dialogs** are created on first open and only between friends with no ban (2.3.6).
    They stay in the list after unfriend/ban, read-only (`frozen: 'not_friends' | 'banned'`), and
    edits/deletes are frozen too. Unban lifts the block but does not restore the friendship.
  - **Crossed friend requests:** requesting someone who already asked you accepts their request.
  - **"Ban" and "Remove from room"** are the same operation (2.4.8: removal is a ban); both buttons
    are kept because the wireframe shows both.
  - **Deleting a message** gives unread counters back to members who had not read it; replies keep
    their text and lose the quote (`reply_to_id` → null, indexed since migration 0001).
  - **Layout:** 4.1.1 says rooms/contacts are on the right, while the wireframe draws them in the
    left column (labelled "RIGHT SIDEBAR"). Settled: "right" is a typo. Three columns as in the
    wireframe: rooms + contacts on the left (collapsible on desktop from a toggle before the logo, remembered per browser), the
    chat in the centre, room info + members on the right; below 900px one drawer from the left.
- **Stage 3 – done.** Attachments, account deletion, UI polish.
  - **Attachments (2.6):** upload first (`POST /chats/:chatId/attachments`, multipart, streamed into
    `FileStorage` with busboy; limits enforced while streaming), then `message:send` links them with an
    optional comment. Images = PNG/JPEG/GIF/WebP by magic bytes, served inline; everything else is
    `application/octet-stream` + `Content-Disposition: attachment` + `nosniff` + sandbox CSP (SVG/HTML
    cannot run on our origin). Unsent uploads are visible to the uploader only and purged after a day by
    the hourly maintenance job. Access always follows *current* membership, so a banned user loses files
    at once while the files stay for others (2.6.5).
  - **Account deletion (2.1.5):** `DELETE /auth/account` with the password. Sessions are revoked first
    (also clears the Redis session cache and drops sockets), then one transaction deletes the user;
    cascades remove owned rooms (their files go via the `delete-files` job), memberships, friendships and
    bans; messages in other chats stay with `author = null` ("deleted user").
  - **UI:** Tailwind v4 (user's choice). Direction "The Corral Rail" picked on the design decision page:
    galvanised-steel top rail, ear-tag yellow as the one loud colour, Barlow / Barlow Condensed
    (self-hosted). Presence is drawn as ear-tag fill instead of ●◐○ glyphs; role is the tag's notch.
    Layout follows spec 4.1.1 text (user's choice): messages left, rooms + contacts and members right; the
    room list compacts to chips while a room is open; a drawer below 900 px. Consecutive messages by
    the same author within 5 min share one header; message actions float on hover/focus.
    WCAG AA colours in both themes. Product/design records: `apps/web/PRODUCT.md`,
    `apps/web/.impeccable/surfaces/src.md`, `apps/web/DESIGN.md`.
- **Stage 4 (stretch): Jabber/XMPP.** Integrate, don't build: run ejabberd (or Prosody) as two
  federated servers in compose, check logins against our app through ejabberd's external
  auth, bridge messages with `@xmpp/component` through the single `MessageService`, build the
  admin connection dashboard and the federation statistics screens on ejabberd's HTTP admin
  API, load test with 50+ `@xmpp/client` clients per server. Module and command names are
  not verified yet.
- **Before submitting:** a load test with 5,000 sockets, realistic rooms and idle cycles, at
  `app=1` and `app=3`. Check delivery under 3 s and presence under 2 s.
  Scripts are in `e2e/load/` (Node + socket.io-client, not k6, because k6 has no Socket.IO client):
  `npm run load:seed` (5,000 users with sessions, rooms, friends and direct chats, inserted with
  `psql` because registration is rate limited), `npm run load:run` (prints PASS/FAIL against those
  goals), `npm run load:clean`.
  Results (2026-11-30, whole stack + load generator on one Mac, 5,000 users, ~30 msg/s,
  ~9,000 deliveries/s):
  - `app=1` fails: the Node event loop saturates (~115% CPU), queues grow, delivery p99 44 s.
    Profile: ~25% websocket frame writes, ~19% drizzle query building, 13.5% presence `flush()`
    (membership + friends query per batch, ~13 emits per change), 12% `message:send`.
  - `app=3` passes: delivery p99 2.2 s (p50 35 ms), presence p99 1.5 s, 0 send errors, 100% delivered.
    Postgres peaks at ~150% CPU and is the next limit.
  - nginx's default `worker_connections 1024` refused sockets well below 5,000 (each proxied
    websocket holds 2); raised to 16384 in `nginx/nginx.main.conf`.
  Cheapest next wins: cache each user's chats/friends for presence `flush()` in Redis, and build the
  `message:new` DTO without re-reading the message.

## Testing

Playwright e2e in `e2e/` (see README), against the running compose stack, serial (shared demo users).
- Done: auth + sessions + password reset via Mailpit, permissions, message pipeline, keyset
  history, unread counters, presence across tabs (`@slow`, real 60 s idle timer), at 1 and 3 replicas.
- Stage 2 rules covered in `api-rooms`, `api-contacts`, `ui-rooms`, `ui-contacts` (incl. the frozen
  dialog after a user ban and "owner cannot leave").
- Stage 3: `api-attachments`, `api-account`, `ui-attachments` (incl. "a banned user loses file access").
- UI tests assert accessible text: unread counters read "N unread", menu badges "Contacts 1 request" /
  "Private rooms 1 invitation".
- Use the `signIn` fixture (`e2e/support/fixtures.ts`) for browsers: it closes them after the
  test. Leftover open tabs act on later tests (e.g. mark messages read for that user).
- Bugs the suite caught in Stage 1, now with regression tests: programmatic list scrolling
  counted as user activity (nobody in a busy room ever went AFK); the chat list's presence
  snapshot overwrote live presence on every unread update; `trust proxy: true` let clients forge
  X-Forwarded-For (now `TRUST_PROXY_HOPS`, default 1).

## Demo data

Users `alice`, `bob`, `carol`, `dave`: emails `<name>@example.com`, password `password123`.
alice owns #general, #engineering (dave is admin there) and the private #core-team;
alice and bob are friends and have a direct chat. Turn off with `SEED_DEMO=false`.
