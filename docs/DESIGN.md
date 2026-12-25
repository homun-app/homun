# DESIGN — the single source of design

Homun's visual rules live in one place: the tokens in `src/renderer/src/styles.css`, the pieces in `src/renderer/src/components/ui/`, the guard in `src/renderer/src/__tests__/design-scan.ts` (the exceptions in `src/renderer/src/lib/design-exceptions.ts`). The rest of the renderer uses them and does not rewrite them. Tailwind's factory measures (text sizes, radii, weights, line heights) are outside the theme: only the ones on this page remain.

## Tokens

The values are the literals of `styles.css`: the light-theme colors live in `:root`, the same names are redefined in the `.dark` block (table at the end); the `--color-*` map in `@theme inline` carries them to the Tailwind utilities.

**Text** — eight sizes, each with its own line height. The system font for everything (`font-sans`); Bricolage Grotesque (`font-display`) only for the page title and document titles; system monospace (`font-mono`) with `label` for section and group titles. The root stays at 16 px.

| Token | Value | When to use |
|---|---|---|
| `--text-label` | 11px | section and group titles (sidebar, bot panel, ModelSelect groups, DropdownMenuLabel, Section caption, ListGroup): monospace, uppercase, 0.06em tracking, weight 500; the color is the `tone` (group titles: muted) |
| `--text-label--line-height` | 16px | the line height that goes with text-label |
| `--text-label--letter-spacing` | 0.06em | the letter spacing that goes with text-label |
| `--text-label--font-weight` | 500 | the font weight that goes with text-label |
| `--text-caption` | 12px | metadata, times, badges, table headers, counters |
| `--text-caption--line-height` | 16px | the line height that goes with text-caption |
| `--text-small` | 13px | grey second lines, descriptions, secondary cells, helper text under fields |
| `--text-small--line-height` | 18px | the line height that goes with text-small |
| `--text-body` | 14px | the interface default (set on body): rows, buttons, fields, menus, cells |
| `--text-body--line-height` | 20px | the line height that goes with text-body |
| `--text-chat` | 15px | chat messages (one-to-one and team), bot and user: the chat is read as many short pieces, one under the other |
| `--text-chat--line-height` | 24px | the line height that goes with text-chat |
| `--text-reading` | 16px | document text, the Guide and its fields: read as long texts |
| `--text-reading--line-height` | 26px | the line height that goes with text-reading |
| `--text-title` | 20px | dialog, card and panel titles; large section titles |
| `--text-title--line-height` | 28px | the line height that goes with text-title |
| `--text-page` | 28px | the page title (with font-display) |
| `--text-page--line-height` | 34px | the line height that goes with text-page |

**Weights and fonts**

| Token | Value | When to use |
|---|---|---|
| `--font-weight-normal` | 400 | body text |
| `--font-weight-medium` | 500 | labels and row titles |
| `--font-weight-semibold` | 600 | titles |
| `--font-display` | "Bricolage Grotesque Variable", "Bricolage Grotesque", system-ui, sans-serif | only the page title and document titles |
| `--font-sans` | ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif | everything else in the interface (set on body): the system font — SF Pro on macOS, Segoe UI on Windows, the system font on Linux. Nothing is bundled for it |
| `--font-mono` | ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace | system monospace font, used for code blocks and section-title labels (`text-label`) |

**Spacing** — strict 4 px Tailwind scale for the rest: `0 1 2 3 4 5 6 8 10 12 16` (enforced by `src/__tests__/guardie/spacing-scale.test.ts`; measured optical exceptions, max 15, live in `spacing-eccezioni.json`).

| Token | Value | When to use |
|---|---|---|
| `--spacing-page-margin` | 32px | the page side margin |
| `--spacing-page-margin-narrow` | 24px | the same margin below 900 px of area |
| `--spacing-section` | 32px | between sections |
| `--spacing-section-head` | 12px | from the section title to the content |
| `--spacing-block` | 16px | between blocks |
| `--spacing-row` | 52px | the list row in pages (with a logo) |
| `--spacing-row-text` | 40px | the text-only list row |
| `--spacing-row-nav` | 36px | the navigation bar item (R3: 52 is for lists, not for a bar) |
| `--spacing-row-pad` | 12px | the vertical padding of the list row |
| `--spacing-row-gap` | 12px | icon → text in the list row |
| `--spacing-control` | 36px | controls: default (buttons, fields, search) |
| `--spacing-control-sm` | 32px | small controls (toolbars, menus, header icons) |
| `--spacing-col-head` | 52px | the row at the top of every column: the drag strip |
| `--spacing-side-pad` | 12px | inner left and right padding of the sidebar and the bot panel |
| `--spacing-row-inset` | 8px | inner left and right padding of every side-column row, section title and status box |
| `--spacing-row-side` | 32px | height of every row and section title in the sidebar and bot panel |
| `--spacing-side-section` | 20px | space above a side-column section title after chats or an open section with rows |
| `--spacing-side-group` | 24px | space between the fixed navigation and the chat rows in the sidebar |
| `--spacing-panel-edge` | 20px | left and right content lines (L and R) of the right panel and Computer views: glyphs sit on them, backgrounds hang outside |

**Radii**

| Token | Value | When to use |
|---|---|---|
| `--radius-control` | 8px | rectangular buttons, fields, menus, selected cells |
| `--radius-surface` | 14px | cards, chat bubbles, popovers, dialogs |

**Content widths** — two, no more (C2, language phase): below that width the content takes the area minus the margins.

| Token | Value | When to use |
|---|---|---|
| `--w-reading` | 720px | chat, documents |
| `--w-wide` | 1120px | EVERY list, card and setting: one width, which does not change with the tab |
| `--container-reading` | var(--w-reading) | the same measure as a container (max-w-reading) |
| `--container-wide` | var(--w-wide) | the same measure as a container (max-w-wide) |

**Shadow**

| Token | Value | When to use |
|---|---|---|
| `--shadow-soft` | 0 2px 8px -2px oklch(0 0 0 / 0.07), 0 1px 2px oklch(0 0 0 / 0.04) | the soft shadow of floating lists (for example the ModelPicker list) |

**Colors — the utility map (`@theme inline`)** — each row carries the theme variable to the Tailwind utility (`bg-primary`, `text-muted-foreground`, `border-border`…).

| Token | Value | When to use |
|---|---|---|
| `--color-background` | var(--background) | the interface background |
| `--color-foreground` | var(--foreground) | the foreground text |
| `--color-card` | var(--card) | the background of cards and of the right panel |
| `--color-card-foreground` | var(--card-foreground) | the text on cards |
| `--color-popover` | var(--popover) | the background of menus and popovers |
| `--color-popover-foreground` | var(--popover-foreground) | the text of menus |
| `--color-primary` | var(--primary) | the primary color (the primary button) |
| `--color-primary-foreground` | var(--primary-foreground) | the text on the primary color |
| `--color-secondary` | var(--secondary) | the secondary background |
| `--color-secondary-foreground` | var(--secondary-foreground) | the text on the secondary background |
| `--color-muted` | var(--muted) | the muted background (hover, secondary) |
| `--color-muted-foreground` | var(--muted-foreground) | the grey of second lines |
| `--color-accent` | var(--accent) | the highlighted menu item (focus) |
| `--color-accent-foreground` | var(--accent-foreground) | the text on the highlighted item |
| `--color-destructive` | var(--destructive) | destructive actions (Reject) |
| `--color-destructive-foreground` | var(--destructive-foreground) | the text on destructive actions |
| `--color-border` | var(--border) | the hairlines |
| `--color-waiting` | var(--waiting) | the amber of “waiting for you” and risk cards |
| `--color-working` | var(--bot-dot-c4) | the blue of “working” (matches the working state sign, tuned for contrast on muted) |
| `--color-input` | var(--input) | the border of fields |
| `--color-ring` | var(--ring) | the keyboard focus ring |
| `--color-ring-offset-background` | var(--background) | the background under the focus ring |
| `--color-chart-1` | var(--chart-1) | the first color of charts and status dots |
| `--color-chart-2` | var(--chart-2) | the second chart color |
| `--color-guide-good` | var(--guide-good) | the green of guide texts (G7) |
| `--color-chart-3` | var(--chart-3) | the third chart color |
| `--color-chart-4` | var(--chart-4) | the fourth chart color |
| `--color-chart-5` | var(--chart-5) | the fifth chart color |
| `--color-sidebar` | var(--sidebar) | the background of the left sidebar |
| `--color-sidebar-foreground` | var(--sidebar-foreground) | the text of the sidebar |
| `--color-sidebar-primary` | var(--sidebar-primary) | the primary color inside the sidebar |
| `--color-sidebar-primary-foreground` | var(--sidebar-primary-foreground) | the text on the sidebar primary |
| `--color-sidebar-accent` | var(--sidebar-accent) | the highlighted sidebar item |
| `--color-sidebar-accent-foreground` | var(--sidebar-accent-foreground) | the text on the highlighted sidebar item |
| `--color-sidebar-border` | var(--sidebar-border) | the sidebar hairlines |
| `--color-sidebar-ring` | var(--sidebar-ring) | the focus ring in the sidebar |
| `--shadow-soft` | var(--shadow-soft) | the Tailwind utility `shadow-soft` |

**Colors — light theme (`:root`)**

| Token | Value | When to use |
|---|---|---|
| `--background` | oklch(1 0 0) | the app background (and of the header veil) |
| `--card` | oklch(0.992 0.001 240) | the background of cards and of the right panel |
| `--muted` | oklch(0.955 0.003 240) | the muted background |
| `--muted-foreground` | oklch(0.46 0.008 240) | the grey of second lines |
| `--foreground` | oklch(0.16 0.008 250) | the foreground text |
| `--border` | oklch(0.905 0.004 240) | the hairlines |
| `--card-foreground` | oklch(0.16 0.008 250) | the text on cards |
| `--popover` | oklch(1 0 0) | the background of menus |
| `--popover-foreground` | oklch(0.16 0.008 250) | the text of menus |
| `--primary` | oklch(0.48 0.105 176) | the primary color (Homun green) |
| `--primary-foreground` | oklch(0.99 0 0) | the text on the primary color |
| `--secondary` | oklch(0.955 0.003 240) | the secondary background |
| `--secondary-foreground` | oklch(0.18 0.008 250) | the text on the secondary background |
| `--accent` | oklch(0.94 0.004 240) | the highlighted menu item |
| `--accent-foreground` | oklch(0.16 0.008 250) | the text on the highlighted item |
| `--destructive` | oklch(0.55 0.22 26) | destructive actions |
| `--destructive-foreground` | oklch(0.99 0 0) | the text on destructive actions |
| `--input` | oklch(0.885 0.005 240) | the border of fields |
| `--ring` | oklch(0.48 0.105 176) | the focus ring |
| `--chart-1` | oklch(0.646 0.222 41.116) | charts and status dots |
| `--chart-2` | oklch(0.6 0.118 184.704) | charts |
| `--guide-good` | oklch(0.48 0.11 175) | the green of guide texts |
| `--chart-3` | oklch(0.398 0.07 227.392) | charts |
| `--chart-4` | oklch(0.828 0.189 84.429) | charts |
| `--chart-5` | oklch(0.769 0.188 70.08) | charts |
| `--sidebar` | oklch(0.968 0.002 240) | the left sidebar |
| `--sidebar-foreground` | oklch(0.16 0.008 250) | the text of the sidebar |
| `--sidebar-primary` | oklch(0.48 0.105 176) | the sidebar primary |
| `--sidebar-primary-foreground` | oklch(0.99 0 0) | the text on the sidebar primary |
| `--sidebar-accent` | oklch(0.925 0.004 240) | the highlighted sidebar item |
| `--sidebar-accent-foreground` | oklch(0.16 0.008 250) | the text on the highlighted item |
| `--sidebar-border` | oklch(0.905 0.004 240) | the sidebar hairlines |
| `--sidebar-ring` | oklch(0.48 0.105 176) | the focus ring in the sidebar |
| `--waiting` | oklch(0.55 0.12 80) | the amber of “waiting for you” and risk cards |
| `--bubble-user` | oklch(0.955 0.003 240) | the bubble of the user's messages: the muted surface, with the normal text color on it (light in both themes — RC1) |
| `--bubble-user-foreground` | oklch(0.16 0.008 250) | the text in the user's bubble: the normal text color (contrast ≥ 4.5:1, measured by user-bubble.test.ts) |
| `--scrollbar-thumb-rest` | color-mix(in oklch, var(--muted-foreground) 30%, transparent) | the scrollbar thumb at rest, in every scrolling container: the muted text color at 30%, on a transparent track (it follows the theme) |
| `--scrollbar-thumb` | var(--scrollbar-thumb-rest) | the thumb the scrollbar reads: at rest the value above; the three `:hover` rules of styles.css switch it to the next one under the pointer |
| `--scrollbar-thumb-hover` | color-mix(in oklch, var(--muted-foreground) 55%, transparent) | the same thumb under the pointer: over the scrolling container, over the thumb, or while dragging it |
| `--bot-ink` | #15282A | bot eyes |
| `--bot-main` | #157A6E | primary bot |
| `--bot-main-ink` | #FFFDFC | primary bot eyes |
| `--bot-soft-c1` | #F4AC7B | peach |
| `--bot-soft-c2` | #ECA1B2 | rose |
| `--bot-soft-c3` | #72C7AD | mint |
| `--bot-soft-c4` | #91B5EA | blue |
| `--bot-soft-c5` | #F1CC84 | gold |
| `--bot-soft-c6` | #7ACBC2 | teal |
| `--bot-soft-c7` | #BEA5DF | lilac |
| `--bot-c1` | oklch(0.68 0.2 45) | the mascot palette (large shapes) |
| `--bot-c2` | oklch(0.65 0.24 355) | the mascot palette |
| `--bot-c3` | oklch(0.72 0.17 155) | the mascot palette |
| `--bot-c4` | oklch(0.62 0.19 255) | the mascot palette |
| `--bot-c5` | oklch(0.82 0.16 90) | the mascot palette |
| `--bot-c6` | oklch(0.7 0.12 195) | the mascot palette |
| `--bot-c7` | oklch(0.25 0.01 80) | the mascot palette |
| `--bot-dot-c1` | oklch(0.51 0.2 45) | bot status dots (R5: the bot's hue, contrast ≥ 3:1) |
| `--bot-dot-c2` | oklch(0.59 0.24 355) | bot status dots |
| `--bot-dot-c3` | oklch(0.39 0.17 155) | bot status dots |
| `--bot-dot-c4` | oklch(0.44 0.19 255) | bot status dots |
| `--bot-dot-c5` | oklch(0.4 0.16 90) | bot status dots |
| `--bot-dot-c6` | oklch(0.39 0.12 195) | bot status dots |
| `--bot-dot-c7` | oklch(0.25 0.01 80) | bot status dots |
| `--shadow-soft` | 0 2px 8px -2px oklch(0 0 0 / 0.07), 0 1px 2px oklch(0 0 0 / 0.04) | the soft shadow |

**Colors — dark theme (`.dark`)** — the same names as the light theme, with the values the `.dark` block redefines.

| Token | Value | When to use |
|---|---|---|
| `--background` | oklch(0.145 0.004 260) | the app background in dark |
| `--foreground` | oklch(0.96 0.003 250) | the text in dark |
| `--card` | oklch(0.20 0.005 260) | cards in dark |
| `--card-foreground` | oklch(0.96 0.003 250) | the text on cards |
| `--popover` | oklch(0.195 0.005 260) | menus in dark |
| `--popover-foreground` | oklch(0.96 0.003 250) | the text of menus |
| `--primary` | oklch(0.54 0.11 176) | the primary color in dark (Homun green, tuned for >= 4.5:1 contrast with primary-foreground) |
| `--primary-foreground` | oklch(0.99 0 0) | the text on the primary color |
| `--secondary` | oklch(0.235 0.005 260) | the secondary background |
| `--secondary-foreground` | oklch(0.96 0.003 250) | the text on the secondary background |
| `--muted` | oklch(0.225 0.005 260) | the muted background |
| `--muted-foreground` | oklch(0.67 0.008 250) | the grey of second lines |
| `--accent` | oklch(0.255 0.006 260) | the highlighted menu item |
| `--accent-foreground` | oklch(0.96 0.003 250) | the text on the highlighted item |
| `--destructive` | oklch(0.68 0.19 24) | destructive actions |
| `--destructive-foreground` | oklch(0.99 0 0) | the text on destructive actions |
| `--border` | oklch(1 0 0 / 10%) | hairlines in dark |
| `--input` | oklch(1 0 0 / 15%) | the border of fields |
| `--ring` | oklch(0.54 0.11 176) | the focus ring |
| `--waiting` | oklch(0.78 0.11 80) | the amber of “waiting for you” |
| `--bubble-user` | oklch(0.21 0.005 260) | the user's bubble: a grey just lighter than the background, like the surfaces |
| `--bubble-user-foreground` | oklch(0.96 0.003 250) | the text in the bubble |
| `--chart-1` | oklch(0.488 0.243 264.376) | charts and status dots |
| `--chart-2` | oklch(0.696 0.17 162.48) | charts |
| `--guide-good` | oklch(0.696 0.17 162.48) | the green of guide texts |
| `--chart-3` | oklch(0.769 0.188 70.08) | charts |
| `--chart-4` | oklch(0.627 0.265 303.9) | charts |
| `--chart-5` | oklch(0.645 0.246 16.439) | charts |
| `--sidebar` | oklch(0.118 0.004 260) | the left sidebar |
| `--sidebar-foreground` | oklch(0.96 0.003 250) | the text of the sidebar |
| `--sidebar-primary` | oklch(0.54 0.11 176) | the sidebar primary |
| `--sidebar-primary-foreground` | oklch(0.99 0 0) | the text on the sidebar primary |
| `--sidebar-accent` | oklch(0.21 0.005 260) | the highlighted sidebar item |
| `--sidebar-accent-foreground` | oklch(0.96 0.003 250) | the text on the highlighted item |
| `--sidebar-border` | oklch(1 0 0 / 9%) | the sidebar hairlines |
| `--sidebar-ring` | oklch(0.54 0.11 176) | the focus ring in the sidebar |
| `--bot-dot-c1` | oklch(0.76 0.2 45) | dots in dark: a brightness you can see (≥ 3:1) |
| `--bot-dot-c2` | oklch(0.81 0.24 355) | dots in dark |
| `--bot-dot-c3` | oklch(0.72 0.17 155) | dots in dark |
| `--bot-dot-c4` | oklch(0.71 0.19 255) | dots in dark |
| `--bot-dot-c5` | oklch(0.82 0.16 90) | dots in dark |
| `--bot-dot-c6` | oklch(0.71 0.12 195) | dots in dark |
| `--bot-dot-c7` | oklch(0.67 0.01 80) | dots in dark (c7 used to be black on black) |

## Components

### stack
The layout column: children one under the other at the distance of a closed variant of the tokens — `gap` tight 8 · block 16 (default, between blocks) · section 32 · none. This is the piece that removes layout `className`s from pages: outside `components/ui/` the distance between blocks is no longer decided. Do not use it for rows (that is Row) or to contain what must scroll (the page shell decides that).
Gallery: impaginazione.

### row
The layout row (NOT the list row: that is ListRow): children side by side, aligned once for all (`align` start · center · baseline · stretch) and at the distance of a closed variant — `gap` tight 8 · item 12 (default) · block 16 · section 32 · none; `wrap` to wrap. Whoever writes “flex items-center gap-3” outside ui/ is rewriting this piece.
Gallery: impaginazione.

### text
The catalog text: seven of the eight token sizes (page 28 · title 20 · body 14, the default · small 13 · caption 12 · label 11, monospace uppercase with 0.06em tracking and weight 500, for section titles only · reading 16), each with its own line height; `text-chat` (15/24, chat messages) is not one of its sizes yet — the chat declares it where a message starts (`BotMarkdown`, the user bubble) and the team summary inherits it from its row; `tone` normal · grey (second lines) · error · success · waiting · working (blue, matching the working state sign) · the app ink (`primary`); `weight` the three theme weights (400 · 500 labels and row titles · 600 titles); `truncate` for the line that gets cut. Outside ui/ you no longer choose a text size with className. The tag is what the text really is — `as`: p (the default) · span · div · label (with `htmlFor`) · h2 · h3 · strong · li · figcaption · legend; `size="inherit"` when the size comes from the parent; `shrink={false}` when it must not shrink (no `min-w-0`): with the props above, the classes are the ones above.
Gallery: testo.

### app-logo
The logo of a catalog app: the repo file (or a data: URL), and when it is missing the initial on a muted tile — never an emoji. The size is given by whoever renders it with `className` (size-8 in rows, size-10 in card headers); the radius and the dark-theme background live in lib/app-logos, in one place.
Gallery: identita.

### avatar
The bot mascot: the REAL drawing of bot/Bot (the five families h-creature · h-robo · h-device · jelly · pixel, the mascot palette --bot-c*), at the closed sizes `size` sm 20 · md 32 (default, rows) · lg 40 (headers) · xl 64; `state` changes eyes and antennas, `label` makes it an image with an accessible name. Do not redraw the mascot outside here and do not confuse the palettes: the status DOT is BotDot.
Gallery: identita.

### bot-dot
The dot of a bot's color: 8 px, tinted from the `--bot-dot-c1…c7` palette (R5: contrast ≥ 3:1 on the row background, in light and dark) — NOT from the mascot palette. The bot's name stays in the text color: the bot's color lives here.
Gallery: identita.

### icon
The catalog icon: Lucide ONLY, with the size written by the piece — `size` sm 16 (default: text and buttons) · lg 20 (headers). Without a size lucide draws 24, and the theme rule is that the size is always written: outside ui/ it is no longer written, this piece writes it. aria-hidden by default: the accessible label lives in the control that carries it.
Gallery: testo.

### grid
The layout grid: children in equal columns (2 by default, or 3 · 4 · 6) at the token distance (`gap` tight 8 · item 12 · block 16 default · section 32). Library cards and column tiles are composed with this, not with a grid written in the page.
Gallery: impaginazione.

### ModelPicker
The combobox with search for picking a model by hand: each row shows id, context window, the vision/reasoning/no-tools labels and the $/M price; you can type a free id and confirm with Enter; `pillTrigger` reduces it to a pill that opens the list. Do not use it where models come from providers still to connect (that is ModelSelect, which offers “Connect”), nor as a generic text field.
Gallery: impostazioni-routine.

### ModelSelect
The model selector per provider: a closed row with the name and the grey provider, a popover with search on top (`px-row-inset` 8 px inner horizontal padding), models grouped by provider (`text-label` 24 px group titles aligned to the item text edge, 12 px space between groups, 0 above the first group and from title to first item, 32 px `--spacing-row-side` items) with capabilities as icons and, below, the providers still to connect; the reasoning level lives in the “⋯” of the closed row. Do not use it for lists outside connected providers (ModelPicker there), nor as a generic select (ui/select).
Gallery: impostazioni-modelli, chat-pannello.

### button
The single button of the interface: primary/secondary/ghost/destructive, heights md 36 and sm 32, one pill radius for all action variants (round for icon-only buttons), independent of color or surface; `icon` for icon-only buttons (with aria-label); `asChild` to dress a link. `link` is the WORDS button: an action inside a sentence (“— close”, “· See why”) or a link in text (“repository”) — no box, no height, no padding; the size and weight are those of the text it sits in, the color that of links, underlined on hover (with `asChild` it dresses an `<a>`). `destructive` is for actions that reject or remove (Reject, Delete): in an approval it is ALWAYS solid red, in the chat card as in the center and in the team queue (K3: one rule). `surface="card"` (K4a) is the closed variant of secondary INSIDE a chat card: on the page secondary is one step darker than the background, on the muted card (already `bg-muted`) it would disappear, so it goes one step lighter (card background); it is added to `variant="secondary"` and does not touch the other variants. The standalone classes used to be called `SU_CARD` (K3) and were added by hand: they are gone. Do not use it for clickable rows of a list (FlatRow), menu items (dropdown-menu) or to write pills by hand.
Gallery: da-approvare (Allow pill, destructive Reject), dialogo-nuovo, card-in-chat (link), scelta (the secondary on the card: surface="card").

### column-head
The 52 px row at the top of EVERY column (sidebar, chat, team, pages): it is the window drag strip, marked `data-col-head` so the probe recognizes it. The right panel keeps the same strip at 48 px (`h-12`, the bot row of the panel: mascot 20 · model pill · ⋯ · ✕), with its content starting below at `pt-12`. Do not use it for content rows or outside the top of a column; every control inside carries `no-drag`, and the content goes in a PageColumn so title and actions stay at the content width.
Gallery: chat, barra.

### data-table
The single table (“Connected”, “Usage and costs”, “Activity”, Log): grey `text-caption` headers, `text-body` cells, `text-small` second lines, 52 px rows, hairlines, no wrapping (`table-fixed` with a `<col>` per column and `truncate` with the full title on hover), horizontal scrolling INSIDE the table. `Cell` for the one-line cell, `CellStack` for the two intended lines. Use FlatList for lists without columns. For Markdown in mission cards, the reading variant uses natural column widths, wrapping cells and sticky headers inside the keyboard-accessible document scroll area. The original text remains available throughout review.
Gallery: plugin-collegati, impostazioni-uso.

### dialog
The modal dialog (Radix): 24 px inner padding on all sides, 16 px between header, body and footer (`gap-4`), 20 px between body sections (`gap-side-section`, 0 after a closed or empty section), `text-title` title, `text-small` description, never taller than the window (scrolls inside), ✕ vertically centered on the title (±1 px); the default width min(32rem, 100%-2rem) is really replaced by the caller's max-w. Do not use it for full-area pages (PageShell) or for menus anchored to a button (dropdown-menu); the dialog, its veil and menus pierce the drag strips.
Gallery: dialogo-nuovo, impostazioni-generali.

### dropdown-menu
The popup menu (Radix): 8 px horizontal inset (`px-row-inset`), 32 px `--spacing-row-side` `text-body` items with 16 px icons, destructive variant, checkbox and radio with a drawn mark, 24 px `text-label` muted group labels (12 px space before a following group via `DropdownMenuGroup`, 0 above the first), 4 px vertical offset (`sideOffset`), shortcuts; separators stay only between actions of different kind (such as Delete); it stays inside the window (collisionPadding 12). Used for both the panel overflow menu (`⋯`, `align="end"`) and the panel model pill menu (`align="start"`). Do not use it for always-visible actions (button) or for tabs (UnderlineTabs).
Gallery: menu-account, chat (the «Ragiona» menu — “Reason”).

### card
The catalog surface: ONE shape only — rounded-surface, theme border, card background, NO shadow — for chat cards and grid cards. The inner padding is a closed variant (`padding` block 16 by default · none for whoever decides it themselves); the content rhythm is decided by whoever fills it (Stack). Do not use it for lists (flush rows: ListGroup) or for menus (popover).
Gallery: superfici.

### filter-chips
The filter pills of the toolbar, in THREE closed variants: `Scelta` (single choice with the count, fully lit in `default` toolbar style; `variant="quiet"` for the side panel — 28 px `h-7`, `text-small` weight 500, 8 px inset `px-row-inset`, muted `secondary` when active, `ghost` muted without background when inactive, inside `FilterChipsRow` with `gap-1` and `bleed` `-ml-row-inset` so the first pill text sits on L — shared by Library filters and Computer sub-tabs) · `Menu` (the menu pill “Bot: all ▾”, which replaces the Library filter `<select>`s) · `Interruttore` (the pill that turns a filter on, “Archived”; `variant="quiet"` puts it in the side-panel pill row with the same measure as the quiet choice — Computer › Commands “Errors · N”, right-aligned with its right edge on R and shown only in that tab with at least one failed item, in place of a third pill row). They replace FilterPill and individual buttons used as filters. They are FILTERS: choosing a setting is Segmented; the counts are brought by whoever uses them.
Gallery: ricerca.

### chat-card
The approval docked above the composer matches the full input width, with 8 px above and below. Transcript cards retain their original width.

THE SHELL OF EVERY CHAT CARD. The surface is one: surface radius, 16 padding, no border, at most 85% of the column wide in the transcript, long text wraps INSIDE; `tone` decides the background (muted, the default · waiting · error). Inside, the rhythm is closed: notice on top · header (the 32 mark — `logo` (the file), `nome` (the initial) or `icona` (a lucide icon), in this order of precedence — · `titolo` in medium weight · grey `sottotitolo` that truncates · `nota` against the right edge) · the body, blocks at 8 px (Text, Stack) · `azioni` at the bottom, at 16, buttons in a row. Cards carry only the body and the clicks: whoever writes margins, headers or button rows outside ui/ is rewriting this piece. Proposals sit on top of it (ProposalCard). K3: `titoloGrande` makes the title the SENTENCE you read before deciding (approval cards: text-title, weight 600, which wraps by itself); `CardBlock` is the recess inside the card (card background, control radius, 12 padding: the arguments of an action, the details of a routine — rows with Text; K4a: `tone="waiting"` turns it into a WAITING STRIP, the same amber as the card tone instead of the card background — the request of whoever is waiting for you); `ChatSurface` is the surface alone, and only the shells above not yet converted use it (K4, K5). Do not use it for the bordered surfaces of pages (that is card).
Gallery: card-in-chat, card-corpo, scelta (the waiting recess).

### proposal-card
THE proposal card in chat — a single object for “the bot proposes, you click”, in the variants Composio app · MCP server · plugin to enable · plugin to install. It sits on top of ChatCard (the shell: surface, header with `logo`/`nome`/`icona`, `titolo`, `sottotitolo`, `nota`, `avviso`, `azioni`) and takes its `tone`. The proposal slots are bounded: `righe` (the THING: trust, where it runs, access — small grey text, 4 px apart) · `perché` (the bot's sentence, in body) · `configurazione` (the form when something is missing, at 12) · `stato` (the final outcomes: Connected, Failed — at 12). Rows are written with Text; outcomes with the `ok`, `waiting` and `destructive` tones of Text; actions inside a sentence with the `link` button. ConnectorCard.tsx and ConnectorCards13.tsx stay LOGIC — data and clicks — on top of this card.
Gallery: proposta.

### tag
The small status label, next to a title (“token expired”, “waiting for confirmation”): caption text on a muted background of its tone (`tone`: neutral, the default · waiting · error · success), with the control radius. It is only read: it is not a button (Button), not a filter (FilterChips).
Gallery: tag.

### disclosure
THE SYSTEM ROW THAT OPENS in chat: compact (text-small, normal weight, muted — it reads as a row, not as a label), as wide as its column, LEFT-ALIGNED (`px-0`, no background at rest, on hover, or active), with the 16 mark · the text that truncates, at the distance of icon and text in a system row (`gap-row-gap`) · the small muted metadata (the time) at the far right · the arrow when there is something to open. On hover, text, mark and arrow transition to `--primary` (no background fill); keyboard focus keeps the `--ring` ring. `Disclosure` is the button (ghost, 32, `px-0`) of whoever manages the state: `aperto` goes into aria-expanded, `apribile` shows the arrow, `tone` colors the mark (normal · success · grey); without metadata or arrow it is the row that moves focus elsewhere. `DisclosureSummary` is the `<summary>` row of a native `<details>`: inside Notice (icon · grey text · arrow), without the browser triangle, sharing the same background-free `--primary` hover rule. In chat, `SystemEventsGroup` and its open child rows stay aligned to the bot reply column (`max-w-[85%]`) with no negative horizontal margin. Do not use it for messages (that is the rendered text) or for list rows (ListRow).
Gallery: card-corpo.

### code
THE CODE of chat, in monospace at the second-line size: the line that does not wrap and scrolls horizontally (a block `<code>`: the command to approve, the file to write), the block that wraps and scrolls inside itself (`aCapo`, a `<pre>`: the text for the model, the technical details), the piece inside a sentence (`inline`: the schedule in parentheses). `tone` decides the background: on card background inside a card (the thing to approve stands out from the amber background) · on muted background, with grey text. Control radius and 12 padding; margins and maximum height are decided by whoever places it (ChatCard, Stack, `className`). Do not use it for table cells (DataTable) or for monospace fields (Input).
Gallery: card-corpo.

### tech-details
THE TECHNICAL DETAILS, closed: the card speaks in words, the technical name (the tool, the action, the REASON for the error as it arrived from the daemon) lives here — a row that opens (“Technical details”, grey in caption) and, below, the code block (Code). The text is always as it is, never translated; the user gets the catalog sentence. `etichetta` changes the row that opens, `aperto` shows the details without a click. It is the only place where the interface shows raw technical text.
Gallery: card-corpo.

### choice-row
THE CHOICE ROW of a question in chat (the question card): one possible answer, 36 high (h-control), with the control radius, on card background, the LETTER (or the mark) in the 20 square in front. Three closed states: normal (a light hairline on hover) · `scelta` (multiple-answer questions: the hairline stays, and `aria-pressed` says so to the keyboard) · `primaria` (the answer the bot recommends: solid, foreground — only in single-answer questions). It is a `<button>`: the focus ring only from the keyboard, the system one. It is not ListRow (the row that opens), Segmented (the choice in a pill) or Button (an action). The FREE answer below the choices is Input `dashed` with a Button secondary `surface="card"` next to it, and the rows sit in the ChatCard column 8 px apart.
Gallery: scelta.

### page-toolbar
The page toolbar, FIXED above the body: `ricerca` (SearchField) on the left · `pillole` (FilterChips) next to it · `vista` on the right (the tabs, the representation switch — ml-auto). The row is at least 40 high (min-h-10). The page fills it, it does not draw it: the wrapper with the margin comes from PageShell, the toolbar comes from this.
Gallery: ricerca.

### team-board

The team header centres the Chat and Map switch between two flexible columns. The team name takes priority over secondary information. The map shows the coordinator above the specialists and uses the existing team overview and pending approvals. The detail panel shares the available width with the map. At narrow widths it takes the whole area. Escape returns focus to the selected card. The map and chat use the same one-time approval actions.

Both composers keep the writing area above the command row. The model selector changes the bot’s saved model. A specialist selection starts a separate draft and adds a mention on send. The conversation remains visible to the team. Local attachments stay in the coordinator draft. Leaving a team still discards remote copies.

The component gallery includes the team-board scene in both themes.

### search-field
The compact variant uses the standard 32 px input inside the settings navigation. Enter opens the first matching section or bot.

THE ONLY search of the app: the lens and the field in a 36 house (h-control), muted background, control radius, width 72 by default (whoever uses it widens it with className). The value is controlled; the testid goes on the FIELD (the probes look for it); the placeholder and the accessible name are brought by whoever uses it. Writing a search field outside here is forbidden (C4 guard).
Gallery: ricerca.

### segmented
The EXCLUSIVE choice in a pill, 36 high (h-control): choosing a setting (“System · Light · Dark”), NOT a filter (those are FilterChips). Radiogroup with the accessible name, the active item solid, the others grey, each reachable with Tab; `fill` divides the width. It brings to the catalog the piece Settings used to call SettingsSegments.
Gallery: campi.

### switch
The switch, ONLY for on/off (exclusive choices are Segmented): role switch with the accessible name, target 32 high (h-control-sm), 24 track inside and 20 knob — the switch measures Settings already drew (Toggle), moved to the catalog. In a row it is the right-hand action together with Button secondary sm.
Gallery: campi.

### textarea
The text area, twin of Input: the same field classes (FIELD_CLASS), and the height is NOT fixed — it grows with the text. The minimum height is a closed variant: `min` sm 64 (default, the description) · md 96 (the message to confirm) · lg 160 (long instructions). resize-y, never horizontally. `surface="card"` (K4a) says it sits INSIDE a chat card (the draft being edited of DraftCard): the catalog recess (card background, no visible border — the same block as CardBlock) that becomes editable, with the system focus ring; without it, on the page the field has its input border.
Gallery: campi, scelta (inside the card), card-in-corso (the draft being edited).

### field
The label with its field: `label` (grey text-small, linked with htmlFor) · the control in `children` (Input, Select, Textarea…) · `aiuto` (the sentence that explains, below, grey) · `errore` (in words below, in the destructive color with role alert — and when it is there, the help steps aside). Pages no longer write the label-field pair by hand.
Gallery: campi.

### empty-state
The empty state: the big grey icon, the title, the SENTENCE that says what to do (the description that no longer sits under the page title goes here, or in the field help) and the optional action that solves it. Centered and airy (py-10), the sentence at most as wide as a document.
Gallery: superfici.

### list-group
The group of flush rows: the group title (`text-label` muted) with the action on the right, and below the rows divided by a hairline (divide-border/50) — NO grey box around the rows, neither in pages nor in Settings. The distance from the title to the rows is gap-section-head (12); between one group and the next it is decided by whoever lists them (Stack gap-section). It replaces SettingsGroup and FlatList.
Gallery: elenchi.

### list-row
THE list row of the app, one object for every list: `segno` (icon, logo, dot or mascot in the 32 house) · `titolo` (text-body 500, truncates) · `sottotitolo` (the grey line) · `metadato` (the grey datum in caption, on the right) · `azione` (on the right: in a row it is always Button secondary sm; Switch only for on/off; text links disappear) · `below` (what sits below, at the title's abscissa). Fixed measures: min-h-row 52 with the mark, 40 without; padding py-row-pad. `clickable` makes the row a button with a muted hover only where you click. It replaces SettingsRow, AppRow, YourRow and hand-written rows.
Gallery: elenchi.

### flat-list
The flush rows: `FlatList` is the list with the hairline between rows (`bleed` adds `-mx-row-inset` so row backgrounds hang 8 px outside L and R), `FlatRow` the row (leading in the 32 slot, title `text-body` weight 500, grey subtitle `text-small`, trailing on the right; min-h-row 52 with leading, 40 without). No background, no box: hover only where you click. `compact` (panel rows): 36 px (`h-row-nav`), 16 px muted leading icon on L, `text-body` weight 400 foreground title, `text-caption` muted `tabular-nums` trailing on R; `inset` applies `rounded-control px-row-inset` so glyphs stay on L/R while hover hangs 8 px outside. Optional `detail` renders an expanded block 4 px below the row (`mt-1`), 8 px before the next row (`mb-2`), background hanging 8 px left of L and ending on R (`mr-row-inset`), with text aligned to the parent row text (`pl-8` with leading icon, `pl-row-inset` without). Do not use it where columns are needed (DataTable) or real cards (`rounded-surface bg-card`). Activity rows (commands, file actions) show what the bot did in words (the model's `description`, else the command label, else "Wrote file.md"); the raw command is in the detail, in monospaced `pre` blocks that wrap. Success prints nothing on the right; only `errore` (destructive) and `ucciso · perso · scaduto` (muted) do. A row with a second line (who did it: a helper, another bot) stays `compact`: the `subtitle` is `text-caption` muted and the row grows to its content — the same 6 px above and below (`py-1.5`: 20 + 16 + 6 + 6 = 48) — with icon and trailing still centered on the first text line (`h-5`, `self-start`); a one-line row stays at 36.
Gallery: impostazioni-cassaforte-plugin, plugin-server.

### input
The text field of the interface: 36 px (`h-control`), control radius, body text, focus ring only from the keyboard; FIELD_CLASS is shared with Select so on a row they have the same height. Do not use it to pick models (ModelPicker/ModelSelect) or to write local field style: at most the measure (`h-control-sm`) and the width. `dashed` (K4a) is the dashed border: the FREE answer below the choices of a chat question (“Write your own…”), a field that is not one of the choices — same field, same focus ring.
Gallery: impostazioni-approvazioni, impostazioni-modelli (connection sheet), scelta (the free answer).

### notice
The compact system row of chat: icon · grey `text-small` text (wraps, does not truncate) · “· N times” · action on the right; tone neutral, warning or destructive; `fill` is the same row FILLED with its tone (the notice strip at the top of a card); K3: `size` small (the default) · body and `weight` 400 · 500 · 600 — the box at the top of chats is in body and weight 600, because it is an invitation to decide. It is only the view: grouping and counting notices lives in lib/notice-rows.ts. Do not use it for bot messages or bubbles (that is the rendered text), nor for blocks: it is a row.
Gallery: chat-avvisi, card-in-chat (fill).

### page-header
The header of a full-area page: back · icon (20, grey) or logo (40) · `text-page` title in font-display · actions on the right; the description sits below, on its own line, never inside the 52 row. The header decides the measures, not whoever uses it. Do not use it for the column headers of chat, sidebar and panels (ColumnHead without PageHeader there); controls in the actions carry `no-drag`.
Gallery: plugin-lista, documento.

### document-page
The TEMPLATE of the Library document: shell at `reading` width (720 — the document is READ), `text-page` title in font-display, round “back” and 40 logo, level 30 above the list. The index can live in the fixed toolbar; the body is the rendered document.
Gallery: gusci.

### detail-page
The TEMPLATE of the detail page of a thing (plugin, server): the list page header with round “back”, icon or logo, title and actions; the SAME wide width (the detail page is no narrower than the list that opened it); its tabs in the toolbar; the body with ListGroup sections. It sits at level 30 above the page (20).
Gallery: gusci.

### list-page
The TEMPLATE of the list page (Plugins, Activity, Library, To approve, Log): header with the title and the main action → ONE 40 toolbar with the tabs (UnderlineTabs, ONE level) on the left — or the search when there are no tabs — plus pills and view on the right → the scrolling body with ListGroup/ListRow or DataTable. ONE width, wide. No description under the title (the sentence goes in the EmptyState or in the field help), never two toolbar rows. The page is filled, not redrawn.
Gallery: gusci.

### page-shell
The shell of every full-area page: `PageShell` (root pinned to the area, fixed header/description/toolbar, scrolling body as direct child of the root, scrollbar on the edge) and `PageColumn` (gutter with the page margin, content centered at reading/page/wide; margin 32, 24 below 900 px of area — container query, not media query; `inset="panel"` and `inset="panel-scroll"` align right-panel fixed bars and scrolling lists to `--spacing-panel-edge` 20 px on both L and R; K3: `sottoTestata` makes the column start below the floating chat header, 64 px — the 52 header plus 12 padding — for the first item of the flow). Do not use it for the column chat and the side panels, and do not center the body by hand: the shell gives the width.
Gallery: plugin-lista, libreria-griglia.

### section
The section: title · action on the right · blocks at 16 px (`gap-block`); from the title to the content 12 px (`gap-section-head`); title in three sizes — `caption` (default, the group label rendered with `text-label` muted), `body`, `title`. No outer margin: the distance between sections is decided by whoever lists them (`gap-section`). Do not use it as a card (the `className` is for that: `rounded-surface bg-card p-4`) or for lists of flush rows.
Gallery: plugin-scheda, da-approvare.

### select
The common native `<select>`, twin of Input: same height (36), same padding and text body, so on a row they coincide. Do not use it to pick a model (ModelSelect), where search or rich rows are needed, and do not write locally styled selects.
Gallery: impostazioni-approvazioni, impostazioni-generali.

### underline-tabs
Tabs as TEXT: the active one in the foreground with a 2 px underline, the others grey; ONE row only, never wrapping — if it does not fit, it scrolls horizontally without a scrollbar and the fades at the sides say there is more; arrow-key keyboard with a roving tablist. Do not use it for page navigation (that is the toolbar) or where pill segments are needed; the base hairline sits on the wrapper, not on the tablist. `quiet` (bot panel): 36 px (`h-control`), `text-body` weight 500 — the active tab in `primary`, with NO underline and no base hairline, the others muted; the divider is the space. `underline` stays the default everywhere else.
Gallery: plugin-connettori, impostazioni-cassaforte.

### chat-files

Chat files use a compact list with the file icon, add action and menu aligned with the name. Adding a file keeps the list open and marks it in the draft. Only Send shares it with the current coordinator. The Library indexes private uploads by their original team message. These entries are visible to the user and stay outside the catalog available to agents. Removing the team removes access. A pinned version and a newer Library version open separately.

### draft-sheets

The team draft owns local attachments. Its picker, tray and resizable preview share one file list. Preview keeps all drafts local. Send commits the message and its attachments together for the coordinator alone. Private copies and pinned Library references reopen in the same viewer. Only verified page references and locally computed filter results link to evidence. Changing the active attachment releases its reader and keeps view settings in memory.

### sheet-grid

Use the virtualized grid for local spreadsheets and delimited data. Keep selection, filters and column widths per sheet. For large inputs, scope search and sorting to the visible block.

### preview-tools

The shared preview toolbar provides labelled navigation, search and zoom. Search applies to the document, PDF pages or current block as indicated by its field. Keep the controls reachable by keyboard when the panel narrows.

### media-preview

Show one local PDF page or raster image on a canvas. Fit, rotate and zoom without changing the source. Search uses the available PDF text layer. No OCR or active document actions.

### text-preview

Show inert Markdown and Word content, numbered source lines or plain text. Large documents use blocks with absolute line or paragraph numbers. Preserve the draft during navigation and expose a retry action on read errors.

### checkbox

Keep the native checkbox inside its label. Show the checked and disabled states independently and preserve keyboard activation.

### floating-search

Place the search field, result count and previous, next and close buttons inside one search region. Keep focus in the field while navigating matches.

### inline-image

Respect the width of the document. Use a white background for diagrams and preserve transparency for ordinary images. The caller handles consent before loading remote content.

### review

Use a labelled dialog for transfer previews. Keep the heading focusable, show source and destination together and allow keyboard access to each file. Display file contents as plain text.

### settings-block

Group related fields with the same horizontal spacing as a settings row. Give each control its own accessible label and let long content wrap.

## Page templates

Every page is a TEMPLATE: a `components/ui/` component that you fill, not redraw. Outside the catalog a page is not drawn: you choose the template and pass it the pieces (rows, sections, toolbar). There are TWO widths — `wide` for every list and setting, `reading` for documents — and they do not change with the tab.

```
┌───────────────────────────── wide 1120 ─────────────────────────────┐
│ header   (PageHeader on the 52 data-col-head row, FIXED)           │
│ tabs     (UnderlineTabs, ONE level — optional)                     │
│ toolbar  (PageToolbar: search · pills · view, FIXED at 40)         │
│ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │
│ scrolling body: ListGroup/ListRow, or DataTable                    │
└─────────────────────────────────────────────────────────────────────┘
```

**ListPage** (list page: Plugins in every tab, Activity, Library › list, To approve, Log): header (title + main action) → optional tabs (ONE level) → `PageToolbar` → body with `ListGroup`/`DataTable`. **One** width only, `wide`, which does not change with the tab. No description under the title: the sentence goes in the empty state (EmptyState) or in the field help. In the toolbar, **beyond three choices, the menu pill**: filters with more than three possible values (the routes, the categories) live in ONE `FilterChipsMenu` that shows the chosen value (“Route: all ▾”), not in a row of pills — the toolbar is a single row with the tabs on the left, the search and a few pills; the filter that is not a choice but a way of seeing (“To fix”, “Archived”) is the toggle pill with the count.
**DetailPage** (the detail page of a plugin, of a server): same header (with “back”), same `wide` width, tabs, `ListGroup` sections. It sits at level 30 above the page (20).
**DocumentPage** (the Library document): `PageShell` at `reading` width (720), `text-page` title in font-display, round 32 “back” and 40 logo.
**SettingsDialog**: navigation on the left, section title, body with `ListGroup` — the same rows and the same actions as pages, no grey boxes. A dialog that does not scroll as a whole: the navigation is fixed, below the column scrolls with the margin inside; content at `wide` width; Vault in `UnderlineTabs`, “Usage and costs” in `DataTable`.
**ChatColumn** and the chat cards: today's measures — left sidebar (`row-nav` 36 items) · `reading` 720 centered reading column (`text-chat` messages, 15/24 — documents stay at `text-reading` 16/26; user bubble `--bubble-user` — the muted surface with the normal text color, light in both themes, cards at 85%), rows 24 px apart (`gap-6`, one-to-one and team) and the blocks of a message 16 px apart (`BotMarkdown`, `gap-4`; documents stay at 12 px — RC2) · team · right panel. Every column has its own `data-col-head` row at 52, fixed with the `.col-head-velo` veil (R2): the transcript scrolls BELOW. Converting the chat is a later phase.

`PageShell` accepts only `width="wide" | "reading"`.

## Rules

Icons: lucide only, 16 px (`size-4`) in text and buttons, 20 px (`size-5`) in headers, 12 px (`size-3`) only for the side-column section chevrons (`side-chevron`); logos 32 (`size-8`) in rows, 40 (`size-10`) in card headers — the size is always written: without it, lucide draws 24.
No emoji in the interface — figures are lucide icons: consistent with the rest, vector, measurable by the guard.
The focus ring only on `:focus-visible` — it must not appear after a mouse click (`data-focus-from: pointer` in styles.css); a `focus:` class would fire on every focus.
Contrast: text ≥ 4.5:1; bot status dots ≥ 3:1 on the row background, in light and dark (`--bot-dot-*` palette, R5).
Permanent errors with “How to fix” (opens the app's detail page, where configuration and alternatives live); “Retry” stays for temporary ones — retrying a permanent cause is useless (R6).
No arbitrary px in classes: `text-[…]`, `p-[…] gap-[…]`, `rounded-[…]`, `w-[…px]`, factory sizes and radii are forbidden — the tokens decide the measures (design-guard; the exceptions, just one, in design-exceptions.ts).
Colors live in styles.css — in the light and dark theme, with the `--color-*` map: no new color written in the renderer.
Line height is tied to the text size: every size has its own (12/16 … 28/34), `leading-` is not written.
Weights 400/500/600 — text, labels and row titles, titles; bold and light are outside the theme.
The spacing scale is strict 4 px multiples (`0 1 2 3 4 5 6 8 10 12 16`) plus the named distances (`--spacing-*`), with the root at 16; `spacing-scale.test.ts` blocks out-of-scale classes outside the measured exceptions in `spacing-eccezioni.json` (cap: 15).
Scrollbars are 6 px wide in the whole app, drawn by the global `::-webkit-scrollbar` rule of styles.css — translucent thumb (`--scrollbar-thumb`), transparent track, a little more visible under the pointer. Never write `scrollbar-width` or `scrollbar-color`: in Chromium they switch the `::-webkit-scrollbar` rules off, and the standard `thin` reserves 11 px instead of the 6 that the fixed columns (`px-1.5`) share with the scrolling body.
No hand-written small caps or letter spacing (`uppercase`, `tracking-` forbidden) — group and section titles use the single `text-label` token.
Dialog titles use DialogTitle as is: text-title, interface font; never text-page or font-display.
Panel sub-tabs and filters are the same pill row (`FilterChipsRow` + `FilterChipsScelta` with `variant="quiet"`): identical position, height, radius, typography, padding, spacing, and active/hover fills.
Panel row hover is inset 8 px (`--spacing-row-inset`) with rounded corners (`rounded-control`), never edge to edge, and stays clear of adjacent row hairlines.
Panel content has one left line and one right line: glyphs sit on them, backgrounds hang outside. Type weight goes down level by level: tabs > pills > rows.
Accent (`--primary`) places: primary buttons, focus rings (`--ring`), selected sidebar row, active quiet panel tab, waiting status dot, text links, and `Disclosure` / `DisclosureSummary` hover (no background fill; text and arrow turn `--primary`).
