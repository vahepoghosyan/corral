---
version: 1
slug: "src"
primary_target: "src"
related_targets: []
---

## Scope

The signed-in chat app (apps/web/src): top menu, chat page, rooms/contacts/sessions pages, modals; plus the
sign-in / register / reset pages. Mode: Operate. Audience: jam reviewers and everyday chat users (PRODUCT.md).
Layout pinned by the user: messages left, rooms + contacts and members on the right (spec 4.1.1 text).
Requirements: WCAG 2.1 AA, light and dark themes. Playwright e2e selects by role/label: keep names stable.

## Direction contract

THESIS: Every person is a livestock ear tag on the corral rail; presence, role and unread read before any text. Refuses the grey-sidebar-plus-blue-accent chat default and avatar circles.

OWN-WORLD: Galvanised steel shell (#26302f rail, pale galvanised ground #e9eeec; dark: steel-night ground), ear-tag yellow #f0c02f as the one loud colour, brand-red owner notch #a2412c, tag-blue admin notch #2f69b0. Barlow for text, Barlow Condensed caps for labels and tag numerals. Square-ish 4px corners, hairline steel rules, no shadows but modal elevation.

STORY: The visitor sees who is here and where the unread is at a glance, reads and writes in the left pane, and administers through menus and modal dialogs without hunting.

FIRST VIEWPORT: 52px steel rail top menu (Corral wordmark, Chat, Public rooms, Private rooms, Contacts, Sessions; me + Sign out right). Left: room header (name, description), message log, composer pinned bottom. Right 340px column: Rooms accordion (folds to chips when a room is open), Contacts with tags, Room info with Manage/Invite/Leave, Members "On the rail" as a run of ear tags.

FORM: The Corral Rail, grounded candidate 6 of 7. seed: 7060522741d7f7cc. Signature move: presence as ear-tag fill (solid online, half AFK, hollow offline), role as the tag's notch, unread as small yellow tags; raises: latched-gate mark for bans/frozen dialogs (ticket wallet), one fixed label size on a strict row grid (transit), same tag anatomy for a person everywhere (goods catalog).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- No logo mark beyond the wordmark.
