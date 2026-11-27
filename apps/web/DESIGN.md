---
name: Corral
description: A classic web chat on a galvanised steel rail, where every person is an ear tag.
colors:
  rail: "#26302f"
  rail-edge: "#3a4645"
  rail-text: "#e3eae7"
  rail-muted: "#b9c4c0"
  ground: "#e9eeec"
  surface: "#f6f8f7"
  panel: "#dfe5e2"
  field: "#ffffff"
  line: "#c3ccc9"
  line-strong: "#93a09c"
  ink: "#1d2524"
  muted: "#4f5b58"
  gray-mark: "#5d6966"
  tag: "#f0c02f"
  tag-edge: "#a8850f"
  tag-ink: "#1d2524"
  owner: "#a2412c"
  admin: "#2f69b0"
  danger: "#9a3221"
  danger-bg: "#f7e4df"
  danger-line: "#d7a99c"
  ok: "#2c6b3f"
  dark-rail: "#0c1111"
  dark-rail-edge: "#263130"
  dark-ground: "#141a1a"
  dark-surface: "#182020"
  dark-panel: "#1c2525"
  dark-field: "#0f1515"
  dark-line: "#2f3b3a"
  dark-line-strong: "#4f5e5b"
  dark-muted: "#a4b0ac"
  dark-gray-mark: "#a0aaa7"
  dark-owner: "#e0765e"
  dark-admin: "#6fa3e6"
  dark-danger: "#f0a493"
  dark-danger-bg: "#3a1f19"
  dark-ok: "#7fcf98"
typography:
  headline:
    fontFamily: "Barlow Condensed, Barlow, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0.01em"
  title:
    fontFamily: "Barlow Condensed, Barlow, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0.01em"
  wordmark:
    fontFamily: "Barlow Condensed, Barlow, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  body:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  control:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1
  small:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Barlow Condensed, Barlow, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.12em"
  tag-numeral:
    fontFamily: "Barlow Condensed, Barlow, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1
rounded:
  focus: "2px"
  sm: "4px"
  md: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  page: "32px"
  row: "34px"
  rail: "52px"
  side: "340px"
components:
  button:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
    height: "32px"
  button-hover:
    backgroundColor: "{colors.surface}"
  button-primary:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.rail-text}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
  button-primary-dark:
    backgroundColor: "{colors.tag}"
    textColor: "{colors.tag-ink}"
  button-primary-disabled:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
  button-danger:
    backgroundColor: "{colors.field}"
    textColor: "{colors.danger}"
    rounded: "{rounded.sm}"
  button-danger-hover:
    backgroundColor: "{colors.danger-bg}"
  button-sm:
    typography: "{typography.small}"
    padding: "6px 10px"
    height: "26px"
  button-rail:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.rail-text}"
    rounded: "{rounded.sm}"
  button-rail-hover:
    backgroundColor: "{colors.rail-edge}"
  input:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
    height: "36px"
  room-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "28px"
  room-chip-active:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.rail-text}"
  room-chip-active-dark:
    backgroundColor: "{colors.tag}"
    textColor: "{colors.tag-ink}"
  ear-tag:
    backgroundColor: "{colors.tag}"
    textColor: "{colors.tag-ink}"
    typography: "{typography.tag-numeral}"
    width: "30px"
    height: "36px"
  ear-tag-sm:
    width: "22px"
    height: "27px"
  unread:
    backgroundColor: "{colors.tag}"
    textColor: "{colors.tag-ink}"
    typography: "{typography.label}"
    padding: "0 6px"
    height: "20px"
  gate:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
  modal:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    width: "min(720px, 92vw)"
  modal-header:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.rail-text}"
    padding: "14px 18px"
---

# Design System: Corral

## Overview

**Creative North Star: "The Corral Rail"**

Corral is a galvanised steel pen with one loud colour on it: ear-tag yellow. The shell is a dark steel rail across the top, the working ground is pale galvanised grey-green, and the only thing allowed to shout is a tag. Every person in the app is a livestock ear tag, and the tag carries state before any text does: its fill is presence, its corner notch is role, and unread counts are small yellow tags of their own. A reviewer scanning the side columns should know who is here, who runs the room and where the unread is without reading a word.

The density is that of a classic web chat, not a social feed: 15px Barlow body, a strict 34px row grid in lists, hairline steel rules between sections, and square-ish 4px corners. Labels are one fixed size of Barlow Condensed caps, so section heads, table headers and counters read as stencilled markings on equipment rather than headings competing with content. Light and dark themes are the same world at different times of day; in the dark the rail goes near-black and yellow takes over the primary role.

The system rejects the grey-sidebar-plus-blue-accent chat default and avatar circles. Depth is flat: the only shadow belongs to things that float over the page (modal dialogs and the narrow-screen drawer).

**Key Characteristics:**
- Steel rail top menu (52px), pale ground, one accent: ear-tag yellow.
- A person is always the same ear tag: fill = presence, notch = role.
- Unread is a small yellow tag with a count; bans and frozen dialogs carry a latched gate.
- Barlow for text, Barlow Condensed caps for labels, headings and tag numerals.
- Hairline rules and 4px corners; no shadows outside overlay elevation.
- WCAG 2.1 AA in both themes, keyed on `html[data-theme]`.

## Colors

A cool, nearly neutral steel-green family carries everything; one saturated yellow marks people and attention, and two role colours live only in tag notches.

All colours are runtime CSS variables on `:root` and `:root[data-theme='dark']`, registered with Tailwind v4 `@theme inline` so every utility follows the theme. The `dark-*` keys in the frontmatter are the dark-theme values of the same semantic variables, not separate roles.

### Primary
- **Ear-Tag Yellow** (tag): the one loud colour. Online tag fill, the top half of an AFK tag, unread counters, the active nav underline, the wordmark, the focus outline, the reconnecting banner, and in dark theme the primary button and active room chip. Text on it is always tag ink, never white.
- **Tag Edge** (tag-edge): the hairline around tags and their punch hole; dark ochre in light theme, the yellow itself in dark theme.

### Secondary
- **Steel Rail** (rail): the top menu, modal headers, the light-theme primary button and active room chip. Its edge (rail-edge) is the 3px rule under the menu.
- **Rail Text / Rail Muted** (rail-text, rail-muted): active and resting nav text on the rail.

### Tertiary
- **Brand Rust** (owner): the owner notch on a tag. Lightened to dark-owner in dark theme.
- **Tag Blue** (admin): the admin notch on a tag. Lightened to dark-admin in dark theme.

### Neutral
- **Galvanised Ground** (ground): page background and the hole colour inside tags.
- **Surface** (surface): chat header, composer bar, modal body, room chips, message action toolbar, disabled primary buttons.
- **Panel** (panel): the side columns (rooms and contacts on the left, room info and members on the right).
- **Field** (field): inputs, textareas and default buttons; pure white in light, deepest steel in dark.
- **Line / Line Strong** (line, line-strong): section rules, table rules, and the stronger edge for controls, chips and offline tags.
- **Ink / Muted** (ink, muted): body text and secondary text (timestamps, captions, placeholders, member status lines).
- **Edited Gray** (gray-mark; dark-gray-mark in dark): only the gray "(edited)" mark on a message, tuned to hold 4.5:1 on every ground.
- **Danger family** (danger, danger-bg, danger-line): destructive buttons, error alerts, notices and the latched gate.
- **OK Green** (ok): success status lines only.

### Named Rules
**The One Loud Colour Rule.** Yellow belongs to tags and to "look here" (unread, current, focus). It is never a decorative fill, a large panel, or a text colour on light grounds.

**The Notch Owns Role Colour Rule.** Rust and blue appear only as a tag's notch. Do not reuse them for links, badges or buttons.

**The Theme Swap Rule.** Primary is steel in light and yellow in dark (`--primary` / `--primary-ink`). Components use the primary variables, never hard-coded rail or tag, when they mean "primary".

## Typography

**Display Font:** Barlow Condensed (with Barlow, system-ui)
**Body Font:** Barlow (with system-ui, sans-serif)

Both are self-hosted through @fontsource (Barlow 400/500/600, Barlow Condensed 600/700).

**Character:** Barlow is a slightly rounded grotesque with the plainness of road and equipment signage; its condensed cut in bold caps reads as stencilled marking. Together they keep long chat sessions calm while state labels stay crisp.

### Hierarchy
- **Headline** (Barlow Condensed 700, 24px, 1.25, 0.01em): page titles and the room name in the chat header.
- **Title** (Barlow Condensed 700, 18-20px, 1.25): section and modal titles (modal header uses 20px on the rail).
- **Wordmark** (Barlow Condensed 700, 22px, 0.06em, uppercase, yellow): "CORRAL" on the rail only.
- **Body** (Barlow 400, 15px, 1.45): messages, descriptions, form text. Confirm text caps at 60ch.
- **Control** (Barlow 600, 14px, line-height 1): buttons; 13px for small buttons. Labels on forms are 500-600.
- **Small** (Barlow 400, 13px; 11px for grouped-message times): timestamps, captions, status lines, quoted replies. Times use tabular numerals.
- **Label** (Barlow Condensed 700, 13px, 0.12em, uppercase, muted): sidebar section heads, Room info, members heading, table headers (0.1em), unread counts.

### Named Rules
**The One Label Size Rule.** Every caps label is 13px Barlow Condensed bold. Labels name the section they head; they never sit above a headline as a tagline.

**The Numeral Rule.** Counts and tag initials are Barlow Condensed bold, so a person's initial and an unread number share one voice.

## Layout

A fixed app frame: a 52px rail on top, then an optional banner row (reconnecting, notices), then the page. The chat page is a three-column grid as in the spec wireframe: a 280px left column (panel colour) with search, the rooms accordion and contacts, collapsible from the panel toggle before the logo in the top rail and remembered per browser; the messages in the centre (fluid); a 280px right column (panel colour) with room info and members. A message log scrolls between a surface-coloured header and a composer pinned to the bottom.

Rhythm is a 4px base: 12px vertical and 16px horizontal inside right-column sections, 24px gutters in the chat column, 32px gutters on list pages (Public rooms, Private rooms, Contacts, Sessions), whose content caps at 56rem (max-w-4xl). List rows share a 34px minimum height; member rows are 44px for touch. Messages sit on a 30px tag column plus 12px gap; consecutive messages from the same author group into tight rows with the time revealed on hover/focus.

Responsive behaviour:
- **Below 900px** both side columns fold into one drawer from the left (width min(340px, 92vw), under the rail; rooms and contacts, then room info and members), opened by the "Rooms & contacts" panel toggle at the left end of the top rail, before the logo (chat page only). It closes with its own close button, Escape, or a tap on the scrim (rgb(13 18 18 / 45%)), and focus returns to the toggle. When closed it is translated off-screen and invisible so it takes no focus. Gutters drop to 14-16px and the composer hint hides.
- **Below 700px** the top-menu links fold behind a Menu button on the rail (carrying a pending count) and drop down as a full-width rail-coloured list with a 3px left marker for the current page; the username collapses to the tag alone.

## Elevation & Depth

Flat by default. Depth comes from tonal layering (ground, surface, panel, field) and hairline rules, not shadows. The single shadow token is overlay elevation, used by the native modal dialog and by the right-column drawer while it is open on narrow screens. Modal backdrops darken to rgb(13 18 18 / 55%).

### Shadow Vocabulary
- **Overlay** (`box-shadow: 0 18px 40px -12px rgb(13 18 18 / 45%), 0 2px 6px rgb(13 18 18 / 18%)`): modal dialogs and the open narrow-screen drawer. Nothing else.

### Named Rules
**The Only Floating Things Rule.** Shadows mean "this floats above the page and owns focus". Cards, chips, buttons, tags and message toolbars stay flat with a hairline border.

## Shapes

Square-ish and engineered. Controls, chips, inputs, fieldsets, the gate and the message toolbar use a 4px radius; dialogs and the sign-in card use 6px; tabs are square with a 3px underline. Rules are 1px hairlines (line) between sections and 3px bars for the rail edge and current-page markers.

The signature silhouette is the ear tag: a rounded shield, flatter at the top and fuller at the bottom (8px 8px 13px 13px / 8px 8px 15px 15px at 30x36px; 6/10/12px at 22x27px), with a 2px edge, a round punch hole near the top and the role notch clipped as a right-angle triangle into the bottom-right corner. The unread counter echoes it with a 4px top / 7px bottom radius.

## Components

### Buttons
One button look for the whole app; variants adjust colour only.
- **Shape:** 4px radius, 1px line-strong border, min height 32px, 8px x 14px padding, 14px semibold.
- **Default:** field background, ink text. Hover darkens the border to ink and fills surface; active presses 1px down. Transitions are 150ms ease-out on colour.
- **Primary (and form submit):** primary fill with primary ink: steel rail with rail text in light, tag yellow with tag ink in dark. Hover goes to ink fill with ground text.
- **Disabled primary:** a defined steel state, not a faded fill: surface background, line-strong border, muted text, full opacity. Other disabled buttons fade to 55%.
- **Danger:** field background, danger text, danger-line border; hover fills danger-bg. Used for Ban, Remove, Delete, Leave confirmations.
- **Quiet:** transparent, borderless, hover fills the 6% hover wash. Used for message actions, close buttons and Leave.
- **Small:** 26px min height, 6px x 10px, 13px.
- **Rail:** for controls on the steel rail and modal header: transparent with rail-edge border and rail text; hover fills rail-edge.

### Chips (room chips)
- **Style:** 28px high, 4px radius, line-strong border on surface, medium-weight room name; an unread tag sits inside the right end.
- **State:** the open room's chip fills steel rail with rail text in light theme, and tag yellow with tag ink in dark theme. Rooms collapse into chips while a room is open, otherwise they list as 34px rows.

### Cards / Containers
- **Corner Style:** 4px for inline containers (gate, reply bar, attachment rows, fieldsets); 6px for dialogs and the sign-in card.
- **Background:** surface or field on the ground/panel layer beneath.
- **Shadow Strategy:** none; see Elevation & Depth.
- **Border:** 1px line, or line-strong for dialogs.
- **Internal Padding:** 10-14px for inline containers, 18px for dialog bodies, 24-28px for the sign-in card.

### Inputs / Fields
- **Style:** field background, 1px line-strong border, 4px radius, 36px min height, 8px x 10px, 15px text, muted placeholder. Search fields carry a 16px search icon inset left.
- **Focus:** border goes to ink, plus the global focus ring.
- **Error:** an alert line in danger text below the control. Checkboxes and radios take rail accent (yellow in dark).

### Navigation
- **Top menu:** the steel rail, 52px, 3px rail-edge rule beneath. Wordmark left, links in Barlow medium, rail-muted at rest, rail-text on hover; the current page gets rail-text and a 3px yellow underline. Pending counts ride on links as unread tags. Right side: your own small tag, username, theme toggle (sun/moon), Sign out as rail buttons.
- **Tabs (modal):** square, transparent, muted text; the selected tab turns ink with a 3px yellow underline on a line-strong baseline.
- **Mobile:** see Layout (Menu button below 700px).

### Ear Tag (signature)
The same tag for a person everywhere: messages, contacts, members, tables, the rail.
- **Fill = presence:** online is solid yellow with tag-ink initial; AFK fills the top half (with the hole) and sets the initial in the hollow lower half so it reads on the page colour; offline is hollow with a line-strong edge and muted initial.
- **Notch = role:** owner rust, admin blue, members none.
- **Sizes:** 30x36px (messages, members) and 22x27px (contacts, rail, tables).
- **Accessibility:** the initial is drawn by CSS so it never enters row text; the tag is an image whose accessible name is the presence status, with a "name: status" title. The punch hole takes the colour of the surface it sits on.

### Unread
A small yellow tag (20px high, min 22px wide) with a Barlow Condensed bold count and a screen-reader suffix ("3 unread", "1 request"). Hidden at zero.

### Latched Gate
For bans and frozen personal dialogs: a 4px-radius danger-bg strip with danger-line border, danger text in medium weight, and the drawn gate icon. Past dialogs with ex-friends carry the gate icon in their row. Global notices use the same palette as a full-width bar.

### Message Row and Actions
Grid of tag column and content; author in semibold, time in muted tabular small, the gray "(edited)" mark after it. Replies quote the original in a 2px line-strong left rule at 13px muted. Row hover/focus fills the 6% hover wash. Actions (Reply, Edit, Delete, each with a 14px drawn icon) float in a 4px-radius surface toolbar with a line border at the row's top right, appearing on hover or focus-within; on hover:none devices they are always visible. Member contact actions follow the same reveal rule. Pending messages sit at 70% opacity with "sending…".

### Modal
Native `dialog`, min(720px, 92vw), max 86vh, 6px radius, line-strong border, surface body, overlay shadow. The header is a steel rail band with a 20px condensed title and a rail close button; Escape closes. Confirms use primary, or danger for destructive verbs.

### Icons
One drawn family on a 24px grid, 1.75 stroke, round caps and joins, currentColor, 16px default and 14px in small buttons. Always inline SVG, aria-hidden.

## Do's and Don'ts

### Do:
- **Do** render every person with the ear tag: fill for presence (solid online, top-half AFK, hollow offline), notch for role (rust owner, blue admin).
- **Do** show unread and pending counts as small yellow tags with a screen-reader label.
- **Do** mark bans and frozen dialogs with the latched gate (danger-bg strip, gate icon).
- **Do** use the primary variables so light theme gets steel and dark theme gets yellow for primary buttons and the active chip.
- **Do** give disabled primary buttons the steel state (surface, line-strong border, muted text) rather than opacity.
- **Do** reveal message and member actions on hover and focus-within, and always show them under `(hover: none)`.
- **Do** keep the yellow focus outline (2px, offset 2px) with its 4px rail-coloured halo on every focusable element.
- **Do** keep text at WCAG AA in both themes; the edited mark is #5d6966 light and #a0aaa7 dark for that reason.
- **Do** honour `prefers-reduced-motion` (all transitions off).

### Don't:
- **Don't** use avatar circles or photos for people; the tag is the person.
- **Don't** build the grey-sidebar-plus-blue-accent chat default.
- **Don't** put rust or blue anywhere but a tag notch.
- **Don't** add shadows to anything that does not float over the page; only modals and the open drawer carry the overlay shadow.
- **Don't** set tag ink on anything but yellow, or put yellow text on light grounds.
- **Don't** use glyph or emoji icons for UI; draw them in the 24px, 1.75-stroke family.
- **Don't** place caps labels above headings as taglines; a label names the section it heads.
