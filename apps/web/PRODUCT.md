# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Jam reviewers** (inferred, not confirmed): Corral is an entry for the AI Herders Jam, judged from its public
  repository via `docker compose up` with the seeded demo users (alice, bob, carol, dave). They click through
  the requirements in a short session and need every feature and its state to be findable and legible.
- **Chat users** (inferred, not confirmed): people who keep the chat open in several tabs for long sessions,
  moving between rooms and personal dialogs, moderating rooms they own or administer.

## Product Purpose

A classic web chat: registration and sessions, public and private rooms, one-to-one personal messages,
contacts/friends, file and image sharing, basic moderation, persistent history, presence. Success is a
complete, consistent implementation of the requirements document
(`docs/2026_04_18_AI_herders_jam_-_requirements_v4-stages 1.pdf`) that runs from one command and holds up
with several replicas.

## Positioning

Deliberately a "classic web chat" (requirements §5): it should resemble a classic web chat rather than a
modern social network or collaboration suite. Rooms and personal dialogs share one model; presence is
honest across tabs (online / AFK / offline).

## Operating Context

- Used in desktop browsers, often in several tabs at once; presence is computed across all tabs.
- Demo data: users alice, bob, carol, dave; rooms #general, #engineering (public), #core-team (private);
  alice and bob are friends with a personal dialog.
- Admin actions (ban/unban, remove member, manage admins, view banned users, delete messages, delete room)
  are reached from menus and done in modal dialogs (§4.5).

## Capabilities and Constraints

- Layout (§4.1, confirmed): top menu; message area with the input at the bottom; **rooms and contacts on the
  right** (spec text, chosen over the wireframe's left column); after entering a room the room list compacts
  into an accordion; room members with online status on the right.
- Presence: ● online, ◐ AFK, ○ offline. Edited messages show a gray "edited" indicator. Unread indicators
  next to room and contact names, cleared on open.
- Attachments: images inline (≤ 3 MB), other files as downloads (≤ 20 MB), original names kept, optional
  comment per attachment; upload button and paste.
- Message text up to 3 KB, multiline, emoji; replies quote the original.
- Frontend: React 19 + Vite SPA, styled with Tailwind v4 (semantic CSS variables, light/dark on `html[data-theme]`). Playwright e2e tests (`e2e/`) select by roles,
  labels and accessible names: visual work must keep those stable.
- Undecided: logo/mark (none exists).

## Brand Commitments

- Name: Corral, set as a Barlow Condensed wordmark (no logo mark). Palette: galvanised steel with ear-tag yellow; type: Barlow and Barlow Condensed, self-hosted via @fontsource (see DESIGN.md).
- Classic web chat, not a social network or collaboration suite (requirements §5).

## Evidence on Hand

- Requirements PDF with wireframes (Appendix B) in `docs/`.
- Seeded demo users, rooms and messages (`apps/api/src/database/seed.ts`).
- No testimonials, customers or metrics exist; none may be invented.

## Product Principles

1. Every requirement visible: a reviewer can find each feature and read its current state without guessing.
2. State over decoration: presence, unread, roles, frozen dialogs and bans are always legible.
3. Classic and calm: familiar chat conventions, comfortable for long sessions.
4. One model, one behaviour: rooms and personal dialogs look and act the same except where the rules differ.

## Accessibility & Inclusion

- WCAG 2.1 AA is required (contrast, keyboard operation, visible focus).
- A dark theme is required alongside the light one.
