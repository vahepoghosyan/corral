# Conventions for working in this repo

**Start here:** read `docs/HANDOFF.md`. It holds the project goal, the 5,000-user scale target,
every architecture decision with its reason, and the stage plan with current status.
The requirements are in `docs/requirements.pdf`. Code comments reference its sections, e.g. (2.4.8).

## Hard rules

1. **No user state in process memory.** Presence, session cache, rate limits, anything that
   another replica might need → Redis or Postgres. The app must work with `--scale app=N`.
2. **Every permission check goes through the chats policy / guards**, for both HTTP
   controllers and socket handlers. Never inline `if (member.role === ...)` in a handler.
3. **Fan-out via Socket.IO rooms** (`rooms.user(id)`, `rooms.chat(id)` in
   `realtime/realtime.types.ts`). Never loop over members to emit.
4. **Persist first, then emit.** A message is broadcast only after it is committed.
5. **Wire types live in `packages/shared`.** API responses and socket payloads use those
   types; add new events to `socket-events.ts` before implementing them.
6. **Files only through `FileStorage`.** Downloads go through an authorized endpoint,
   never static serving. Storage keys are server-generated.
7. **Slow/bulk work goes to BullMQ** (`jobs/`): file deletion, emails, cleanups.
8. **Schema changes** = edit `schema.ts` + `npm run db:generate`. Never edit an applied migration.

## Style

- Feature module layout: `<feature>.module.ts`, `<feature>.controller.ts`, `<feature>.service.ts`,
  `<feature>.gateway.ts` (if it has socket events), `dto/` with zod schemas.
- Validate all input with zod at the edge (HTTP body/query, socket payloads).
- Inject the DB with `@InjectDb() db: Db`; use transactions for multi-row invariants
  (membership + bans, ownership, deletion).
- History pagination is keyset (`id < before ORDER BY id DESC LIMIT n`), never OFFSET.
- Frontend: no styling work until the functional stages are done.
- New behaviour gets a Playwright test in `e2e/` (API/socket in `api-*.spec.ts`, UI in
  `ui-*.spec.ts`); run `npm run e2e:fast` against `docker compose up` before calling a stage done.
