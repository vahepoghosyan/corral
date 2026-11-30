# Corral

Corral is a classic web chat: rooms, personal messages, contacts, attachments, presence.
NestJS + Socket.IO + PostgreSQL + Redis, React (Vite) frontend.

<img src="docs/demo/corral-reel.gif" width="270" alt="Corral reel: the camera zooms in as a message is sent live, a reply with an image, unread counters, presence tags and dark mode">

Reel (1080×1920 MP4): [docs/demo/corral-reel.mp4](docs/demo/corral-reel.mp4) · screenshots: [docs/screenshots/](docs/screenshots/)

## Run

```bash
docker compose up
```

The first run builds the images. After pulling new code, use `docker compose up --build` to rebuild them.

- App: http://localhost:8080
- Mail inbox (password reset emails): http://localhost:8025
- Demo users (seeded): `alice`, `bob`, `carol`, `dave` — emails `<name>@example.com`, password `password123`.
  Disable with `SEED_DEMO=false`.

Scale the API horizontally:

```bash
docker compose up --build --scale app=3
```

nginx spreads HTTP and websocket connections across replicas. Socket events reach
every replica through the Socket.IO Redis adapter, and shared state (presence,
session cache, jobs) lives in Redis, so replicas are interchangeable.

## Frontend

React 19 + Vite, styled with Tailwind v4 (`apps/web/src/styles/app.css` holds the theme tokens and the few
custom components). Light and dark themes (toggle in the top menu, system default). The visual direction
("The Corral Rail": every person is an ear tag whose fill shows presence and notch shows role) is recorded in
`apps/web/.impeccable/surfaces/src.md` and `apps/web/DESIGN.md`.

## Architecture

```
nginx ──► app ×N (NestJS, no local state)
            ├── PostgreSQL   source of truth
            ├── Redis        Socket.IO adapter, presence, session cache, BullMQ
            └── /data/files  attachments (volume shared by all replicas)
migrate (one-shot)  applies SQL migrations + demo seed before app starts
mailpit             catches outgoing email
```

## Repository layout

```
packages/shared/        types shared by API and web: DTOs, socket event contract, limits, enums
apps/api/
  drizzle/              generated SQL migrations (committed)
  src/
    main.ts             bootstrap (global /api prefix, Redis Socket.IO adapter)
    app.module.ts
    config/             env validation (zod) + typed AppConfig
    database/           Drizzle schema, DB module, migrate + seed scripts
    redis/              shared Redis client
    realtime/           Socket.IO adapter, base gateway, socket typings, room names
    jobs/               BullMQ queues and processors
    storage/            FileStorage interface + local file-system implementation
    health/             GET /api/health
    common/             cross-cutting helpers (password hashing, guards, ...)
    modules/            feature modules: auth, users, sessions, presence,
                        chats, messages, attachments, contacts
apps/web/
  src/
    main.tsx
    app/                app shell
    lib/                http client, typed socket client
nginx/                  web build + reverse proxy / load balancer
```

## API (Stage 1)

All routes are under `/api` and need the session cookie unless marked public.

| Route | |
|---|---|
| `POST /auth/register` · `POST /auth/login` (public) | sets the httpOnly `sid` cookie; `remember: true` makes it persistent |
| `POST /auth/logout` · `GET /auth/me` | |
| `POST /auth/password/forgot` · `POST /auth/password/reset` (public) | one-hour single-use link, mailed through the `mail` queue; reset signs out every session |
| `POST /auth/password/change` | signs out every other session |
| `GET /sessions` · `DELETE /sessions/:id` · `DELETE /sessions` | list, revoke one, revoke all others; revoked tabs get `session:revoked` and are disconnected |
| `GET /chats` · `GET /chats/:chatId/members` · `GET /chats/:chatId/messages?before=&limit=` | my chats with unread counts (and `frozen` for read-only dialogs), members with presence, keyset history |
| `GET /rooms?q=` · `POST /rooms` · `GET/PATCH/DELETE /rooms/:chatId` | public catalog, create, details / settings / delete (owner) |
| `POST /rooms/:chatId/join` · `POST /rooms/:chatId/leave` | join a public room, leave (not the owner) |
| `DELETE /rooms/:chatId/members/:userId` · `GET/POST /rooms/:chatId/bans` · `DELETE /rooms/:chatId/bans/:userId` | remove member (= ban), ban list with who banned, ban, unban (admins) |
| `PUT/DELETE /rooms/:chatId/admins/:userId` | make / remove admin |
| `POST /rooms/:chatId/invitations` · `GET /invitations` · `POST /invitations/:id/accept` · `DELETE /invitations/:id` | invite to a private room by username, my invitations, accept, decline |
| `GET /contacts` · `GET/POST /contacts/requests` · `POST /contacts/requests/:id/accept` · `DELETE /contacts/requests/:id` | friends, requests (by username or user id, optional message), accept, decline/cancel |
| `DELETE /contacts/:userId` · `GET/POST /contacts/bans` · `DELETE /contacts/bans/:userId` · `POST /contacts/:userId/chat` | unfriend, user-to-user bans, open (create) the personal dialog |
| `POST /chats/:chatId/attachments` (multipart `file`) · `GET /attachments/:id` | upload (streamed, 20 MB / 3 MB images, images recognised by content), authorized download for current members only |
| `DELETE /auth/account` (`{ password }`) | delete the account: owned rooms with their messages and files, memberships, sessions |

Socket events are typed in `packages/shared/src/socket-events.ts`: `message:send` / `message:edit` /
`message:delete` (ack with the result), `chat:open` / `chat:close` (member presence for the open chat),
`chat:read`, `presence:activity`; the server pushes `message:*`, `presence:update`, `unread:update`,
`chat:membership`, `contacts:changed`, `invitations:changed`, `session:revoked`.

## Local development

```bash
npm install
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis mailpit
cp .env.example .env    # then uncomment the local DATABASE_URL / REDIS_URL / FILES_DIR lines
npm run build -w @corral/shared
npm run db:migrate -w @corral/api    # requires `npm run build -w @corral/api` first
npm run dev:api                    # http://localhost:3000
npm run dev:web                    # http://localhost:5173
```

Changing the database schema: edit `apps/api/src/database/schema.ts`, then
`npm run db:generate` and commit the new file in `apps/api/drizzle/`.

## End-to-end tests

Playwright tests in `e2e/` run against the compose stack: the HTTP API and socket contract
(`api-*.spec.ts`) and the UI in real browsers (`ui-*.spec.ts`, one browser context per user).

```bash
npm install && npm run e2e:install   # once: installs Chromium for Playwright
docker compose up --build -d         # also works with --scale app=3
npm run e2e:fast                     # ~20 s, skips @slow
npm run e2e                          # everything, incl. the 2-minute multi-tab presence test
npm run e2e -- --ui                  # Playwright UI mode
```

Tests share the seeded demo users, so they run serially. Global setup checks that the app
and Mailpit are up and clears the Redis rate-limit counters (via `docker compose exec`), so
repeated runs do not hit 429s. Point at another deployment with `E2E_BASE_URL` / `E2E_MAILPIT_URL`.

## Screenshots and demo video

Both are Playwright scripts in `e2e/demo/` that run against the compose stack. They register
their own cast (nora/theo/ivy/omar, mia/jonas/sana/ivo, with a number appended once a name is
taken) and never wipe data. The reel records one signed-in window with Chrome's screencast at 2x
while the others act offstage, logs a camera cue per action, then renders a vertical video frame
by frame: eased zoom onto each action, a punch-in on clicks, animated captions, intro/outro cards.

```bash
npm run screenshots   # → docs/screenshots/*.png (desktop light/dark, dialogs, phone), ~10 s
npm run demo:reel     # → docs/demo/corral-reel.mp4 (9:16, ~26 s) + .gif, ~70 s; needs ffmpeg
```

## Stages

- **Stage 0 – skeleton** ✅ monorepo, compose, schema + migrations, shared contract, seed, smoke-test page
- **Stage 1** ✅ auth & sessions, global chat over websockets, presence, message pipeline
- **Stage 2** ✅ rooms, members, permissions, main page, personal chats
- **Stage 3** ✅ attachments, account deletion, UI polish (Tailwind, light + dark)
