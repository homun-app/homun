# DESIGN — the single source of design

Homun's visual rules live in one place: the tokens in `src/renderer/src/styles.css`, the pieces in `src/renderer/src/components/ui/`, the guard in `src/renderer/src/__tests__/design-scan.ts` (the exceptions in `src/renderer/src/lib/design-exceptions.ts`). The rest of the renderer uses them and does not rewrite them. Tailwind's factory measures (text sizes, radii, weights, line heights) are outside the theme: only the ones on this page remain.

## Tokens

The values are the literals of `styles.css`: the light-theme colors live in `:root`, the same names are redefined in the `.dark` block (table at the end); the `--color-*` map in `@theme inline` carries them to the Tailwind utilities.

**Text** — eight sizes, each with its own line height. The system font for everything (`font-sans`); titles included (`font-display` is the same family). `label` is the plain grey text of section and group titles. The root stays at 16 px.

| Token | Value | When to use |
|---|---|---|
| `--text-label` | 14px | section and group titles: plain words, muted, weight 400 (no monospace, no uppercase) |
| `--text-label--line-height` | 20px | the line height that goes with text-label |
| `--text-label--font-weight` | 400 | the font weight that goes with text-label |
| `--text-caption` | 12px | counters and the letter of a choice; times and second lines are `text-small`, badges and table headers `text-body` |
| `--text-caption--line-height` | 16px | the line height that goes with text-caption |
| `--text-small` | 13px | grey second lines, descriptions, secondary cells, helper text under fields |
| `--text-small--line-height` | 18px | the line height that goes with text-small |
| `--text-body` | 14px | the interface default (set on body): rows, buttons, fields, menus, cells |
| `--text-body--line-height` | 20px | the line height that goes with text-body |
| `--text-chat` | 15px | the text of the page: chat messages, titles of column heads, list rows and settings rows |
| `--text-chat--line-height` | 22px | the line height that goes with text-chat |
| `--text-reading` | 16px | document text: read as a long text |
| `--text-reading--line-height` | 26px | the line height that goes with text-reading |
| `--text-bubble` | 16px | what the bot says in the first-run guide, and the name of a large choice |
| `--text-bubble--line-height` | 23px | the line height that goes with text-bubble |
| `--text-title` | 20px | dialog, card and panel titles; large section titles |
| `--text-title--line-height` | 28px | the line height that goes with text-title |
| `--text-heading` | 26px | the name of a page: Library, To approve |
| `--text-heading--line-height` | 34px | the line height that goes with text-heading |
| `--text-page` | 24px | the large title of the guide and of an open document |
| `--text-page--line-height` | 32px | the line height that goes with text-page |
| `--text-figure` | 30px | the one large number of a page: the cost of the period |
| `--text-figure--line-height` | 38px | the line height that goes with text-figure |

**Weights and fonts**

| Token | Value | When to use |
|---|---|---|
| `--font-weight-normal` | 400 | body text |
| `--font-weight-medium` | 500 | labels and row titles |
| `--font-weight-semibold` | 600 | titles |
| `--font-display` | var(--font-sans) | titles: the system font, like everything else |
| `--font-sans` | ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif | everything else in the interface (set on body): the system font — SF Pro on macOS, Segoe UI on Windows, the system font on Linux. Nothing is bundled for it |
| `--font-mono` | ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace | system monospace font, used for code only |

**Spacing** — strict 4 px Tailwind scale for the rest: `0 1 2 3 4 5 6 8 10 12 16` (enforced by `src/__tests__/guardie/spacing-scale.test.ts`; measured optical exceptions, max 15, live in `spacing-eccezioni.json`).

| Token | Value | When to use |
|---|---|---|
| `--spacing-page-margin` | 28px | the page side margin |
| `--spacing-page-margin-narrow` | 28px | the same margin below 900 px of area |
| `--spacing-section` | 32px | between sections |
| `--spacing-group` | 30px | between the groups of a settings page |
| `--spacing-choice-pad` | 11px | above and below the text of a choice card |
| `--spacing-section-head` | 12px | older sections that still ask for it; `Section` and `ListGroup` put 4 px (`gap-1`) between the title and the content |
| `--spacing-block` | 16px | between blocks |
| `--spacing-row` | 52px | the list row in pages (with a logo) |
| `--spacing-row-text` | 40px | the text-only list row |
| `--spacing-row-nav` | 34px | a row of the navigation, of a menu, of a search field and of a segmented control |
| `--spacing-row-pad` | 13px | the vertical padding of a settings row (hairline below, no hover) |
| `--spacing-row-gap` | 12px | icon → text in the list row |
| `--spacing-control` | 32px | every control: buttons, selects, tabs, icon buttons |
| `--spacing-control-sm` | 32px | the same height, kept for the call sites that ask for the small size |
| `--spacing-field` | 38px | a text field on its own line |
| `--spacing-chip` | 30px | a file chip |
| `--spacing-icon` | 18px | the icon inside a control or a row |
| `--spacing-btn-inset` | 14px | side padding of a button |
| `--spacing-bubble-inset` | 15px | side padding of the person's bubble |
| `--spacing-chat-gap` | 26px | between two messages of a chat |
| `--spacing-chat-edge` | 38px | from the edge of the chat area to its words |
| `--spacing-chat-top` | 68px | from the top of the chat to its first message, under the line with the name |
| `--spacing-btn-gap` | 7px | icon to words inside a button |
| `--spacing-label-gap` | 6px | from the large title of a guide step to its sentence, and under the title of a soft box |
| `--spacing-nav-inset` | 10px | side padding and icon gap of navigation rows, menu rows and tabs |
| `--spacing-item-pad` | 9px | vertical padding of a list row that opens (hover, no hairline) and of a table cell |
| `--spacing-menu-pad` | 5px | the padding of a menu |
| `--spacing-seg-pad` | 3px | the padding of a segmented control, and the inset of the switch knob |
| `--spacing-hair` | 2px | between two rows of a side column or of a menu, and around the views of the computer |
| `--spacing-card-inset` | 18px | side padding of a card, and the distance between blocks of a dialog |
| `--spacing-empty` | 96px | the air above and below an empty state |
| `--spacing-col-head` | 46px | the row at the top of every column: the drag strip |
| `--spacing-side-pad` | 12px | inner left and right padding of the sidebar and the bot panel |
| `--spacing-row-inset` | 8px | inner left and right padding of every side-column row, section title and status box |
| `--spacing-row-side` | 34px | height of the list rows and of the segmented controls |
| `--spacing-side-section` | 20px | space above a side-column section title after chats or an open section with rows |
| `--spacing-side-group` | 14px | space above a section title in the sidebar and above a group of the right column |
| `--spacing-panel-edge` | 20px | left and right content lines (L and R) of the right panel and Computer views: glyphs sit on them, backgrounds hang outside |

**Radii**

| Token | Value | When to use |
|---|---|---|
| `--radius-badge` | 6px | the «Nuovo» mark on a sheet |
| `--radius-control` | 8px | icon buttons, navigation and menu rows, segments |
| `--radius-button` | 9px | buttons, selects, tabs, chips |
| `--radius-field` | 10px | text fields, list rows that open |
| `--radius-segment` | 11px | the frame of a segmented control |
| `--radius-menu` | 12px | menus, soft boxes, chat bubbles |
| `--radius-choice` | 13px | the large choice cards of the guide |
| `--radius-surface` | 14px | cards |
| `--radius-composer` | 18px | the writing field |
| `--radius-dialog` | 16px | dialogs |

**Content widths** — four, one per kind of page (approved mockups, 27 December 2026). They are the target: Activity, To approve and Plugins still ask for `wide` and move to their own width when their screens are redrawn. Below that width the content takes the area minus the margins.

| Token | Value | When to use |
|---|---|---|
| `--w-reading` | 744px | chat and documents (the mockup column is 796 with 26 on each side) |
| `--w-chat` | 708px | the words of a chat, inside its margins |
| `--w-composer` | 744px | the writing field, a little wider than the words above it |
| `--w-wide` | 924px | the Library (980 with its margins) |
| `--w-page` | 804px | lists: To approve, Activity, Plugins (860 with its margins) |
| `--w-settings` | 664px | settings and forms (720 with its margins) |
| `--w-usage` | 704px | “Usage and costs”, a table of five columns (760 with its margins) |
| `--panel-width` | clamp(380px, 29vw, 640px) | the right column of a page (DetailColumn): 29% of the window, from 380 to 640 — not a content width |
| `--container-reading` | var(--w-reading) | the same measure as a container (max-w-reading) |
| `--container-chat` | var(--w-chat) | the same measure as a container (max-w-chat) |
| `--container-composer` | var(--w-composer) | the same measure as a container (max-w-composer) |
| `--container-wide` | var(--w-wide) | the same measure as a container (max-w-wide) |
| `--container-page` | var(--w-page) | the same measure as a container (max-w-page) |
| `--container-settings` | var(--w-settings) | the same measure as a container (max-w-settings) |
| `--container-usage` | var(--w-usage) | the same measure as a container (max-w-usage) |
| `--container-sentence` | 62ch | the sentence under the name of a settings row |
| `--container-foot` | 68ch | the sentence under a settings group |

**Shadow**

| Token | Value | When to use |
|---|---|---|
| `--shadow-soft` | 0 2px 10px rgb(20 40 40 / 0.05) | the soft shadow of floating lists (for example the ModelPicker list) |
| `--shadow-menu` | 0 8px 24px rgb(20 40 40 / 0.14) | menus and popovers |
| `--shadow-dialog` | 0 24px 70px rgb(10 25 25 / 0.3) | dialogs |
| `--color-veil` | rgb(15 25 25 / 0.34) | the veil behind a dialog |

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
| `--color-primary-hover` | var(--primary-hover) | the green button under the pointer |
| `--text-color-primary` | var(--primary-text) | `text-primary` only: green words, lighter in dark where the button green cannot be read |
| `--color-secondary` | var(--secondary) | the secondary background |
| `--color-secondary-foreground` | var(--secondary-foreground) | the text on the secondary background |
| `--color-muted` | var(--muted) | the muted background (hover, secondary) |
| `--color-muted-foreground` | var(--muted-foreground) | the grey of second lines |
| `--color-accent` | var(--accent) | the highlighted menu item (focus) |
| `--color-accent-foreground` | var(--accent-foreground) | the text on the highlighted item |
| `--color-destructive` | var(--destructive) | destructive actions (Reject) |
| `--color-destructive-foreground` | var(--destructive-foreground) | the text on destructive actions |
| `--color-destructive-soft` | var(--destructive-soft) | the background of an error block |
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
| `--color-team-gray` | var(--team-gray) | the gray a team can have |
| `--color-team-red` | var(--team-red) | the red a team can have |
| `--color-team-orange` | var(--team-orange) | the orange a team can have |
| `--color-team-ochre` | var(--team-ochre) | the ochre a team can have |
| `--color-team-sky` | var(--team-sky) | the sky a team can have |
| `--color-team-blue` | var(--team-blue) | the blue a team can have |
| `--color-team-violet` | var(--team-violet) | the violet a team can have |
| `--color-team-pink` | var(--team-pink) | the pink a team can have |
| `--color-sidebar` | var(--sidebar) | the background of the left sidebar |
| `--color-sidebar-foreground` | var(--sidebar-foreground) | the text of the sidebar |
| `--color-sidebar-primary` | var(--sidebar-primary) | the primary color inside the sidebar |
| `--color-sidebar-primary-foreground` | var(--sidebar-primary-foreground) | the text on the sidebar primary |
| `--color-sidebar-accent` | var(--sidebar-accent) | the highlighted sidebar item |
| `--color-sidebar-accent-foreground` | var(--sidebar-accent-foreground) | the text on the highlighted sidebar item |
| `--color-sidebar-hover` | var(--sidebar-hover) | a sidebar row under the pointer |
| `--color-sidebar-border` | var(--sidebar-border) | the sidebar hairlines |
| `--color-sidebar-ring` | var(--sidebar-ring) | the focus ring in the sidebar |
| `--shadow-soft` | var(--shadow-soft) | the Tailwind utility `shadow-soft` |

**Colors — light theme (`:root`)**

| Token | Value | When to use |
|---|---|---|
| `--background` | oklch(1 0 0) | the app background (and of the header veil) |
| `--card` | oklch(1 0 0) | the background of cards and of the right panel |
| `--muted` | oklch(0.975 0.002 197) | the muted background |
| `--muted-foreground` | oklch(0.494 0.009 197) | the grey of second lines |
| `--foreground` | oklch(0.224 0.003 197) | the foreground text |
| `--border` | oklch(0.931 0.003 174) | the hairlines |
| `--card-foreground` | oklch(0.224 0.003 197) | the text on cards |
| `--popover` | oklch(1 0 0) | the background of menus |
| `--popover-foreground` | oklch(0.224 0.003 197) | the text of menus |
| `--primary` | oklch(0.523 0.088 183) | the primary color (Homun green) |
| `--primary-foreground` | oklch(1 0 0) | the text on the primary color |
| `--primary-hover` | oklch(0.4604 0.0775 183) | the green button under the pointer |
| `--primary-text` | oklch(0.4602 0.0778 183) | green words on the page: links, counters, “connected” |
| `--secondary` | oklch(0.905 0.007 185) | the secondary background |
| `--secondary-foreground` | oklch(0.224 0.003 197) | the text on the secondary background |
| `--accent` | oklch(0.948 0.002 197) | the highlighted menu item |
| `--accent-foreground` | oklch(0.224 0.003 197) | the text on the highlighted item |
| `--destructive` | oklch(0.501 0.178 28.7) | destructive actions |
| `--destructive-foreground` | oklch(1 0 0) | the text on destructive actions |
| `--destructive-soft` | oklch(0.955 0.016 22) | the background of an error block |
| `--input` | oklch(0.88 0.007 185) | the border of fields |
| `--sheet-desk` | oklch(0.962 0.007 185) | the light desk under a small sheet; like all the `--sheet-*`, the same in the dark theme: a sheet is paper |
| `--sheet` | oklch(1 0 0) | the paper of a small sheet |
| `--sheet-line` | oklch(0.896 0.006 183) | the edge and the lines of a small sheet |
| `--sheet-title` | oklch(0.494 0.009 197) | the title of a small sheet |
| `--sheet-cell` | oklch(0.806 0.01 181) | the cells of a small table |
| `--sheet-text` | oklch(0.845 0.009 180) | the lines of text of a small sheet |
| `--sheet-mark` | oklch(0.523 0.088 183) | the marked cell of a small table |
| `--ring` | oklch(0.523 0.088 183) | the focus ring |
| `--chart-1` | oklch(0.646 0.222 41.116) | charts and status dots |
| `--chart-2` | oklch(0.4602 0.0778 183) | charts |
| `--guide-good` | oklch(0.4602 0.0778 183) | the green of guide texts |
| `--chart-3` | oklch(0.398 0.07 227.392) | charts |
| `--chart-4` | oklch(0.828 0.189 84.429) | charts |
| `--chart-5` | oklch(0.769 0.188 70.08) | charts |
| `--sidebar` | oklch(0.963 0.002 197) | the left sidebar |
| `--sidebar-foreground` | oklch(0.224 0.003 197) | the text of the sidebar |
| `--sidebar-primary` | oklch(0.523 0.088 183) | the sidebar primary |
| `--sidebar-primary-foreground` | oklch(1 0 0) | the text on the sidebar primary |
| `--sidebar-accent` | oklch(0.905 0.007 185) | the highlighted sidebar item |
| `--sidebar-accent-foreground` | oklch(0.224 0.003 197) | the text on the highlighted item |
| `--sidebar-hover` | oklch(0.934 0.004 197) | a sidebar row under the pointer |
| `--sidebar-border` | oklch(0.931 0.003 174) | the sidebar hairlines |
| `--sidebar-ring` | oklch(0.523 0.088 183) | the focus ring in the sidebar |
| `--waiting` | oklch(0.508 0.108 73.3) | the amber of “waiting for you” and risk cards |
| `--bubble-user` | oklch(0.954 0.013 179) | the bubble of the user's messages: a pale mint, with the normal text color on it (light in both themes — RC1) |
| `--bubble-user-foreground` | oklch(0.224 0.003 197) | the text in the user's bubble: the normal text color (contrast ≥ 4.5:1, measured by user-bubble.test.ts) |
| `--scrollbar-thumb-rest` | rgb(20 40 40 / 0.15) | the scrollbar thumb at rest: a 2 px line, at most 40 px tall, inside a 6 px gutter |
| `--scrollbar-thumb-hover` | rgb(20 40 40 / 0.36) | the same line, 3 px, with the pointer on the thumb |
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
| `--team-gray` | #69716f | the color of a team |
| `--team-red` | #c4372c | the color of a team |
| `--team-orange` | #b9531a | the color of a team |
| `--team-ochre` | #8d6708 | the color of a team |
| `--team-sky` | #1f7ba6 | the color of a team |
| `--team-blue` | #2f66d0 | the color of a team |
| `--team-violet` | #7650c9 | the color of a team |
| `--team-pink` | #b83a78 | the color of a team |
| `--shadow-soft` | 0 2px 10px rgb(20 40 40 / 0.05) | the soft shadow |

**Colors — dark theme (`.dark`)** — the same names as the light theme, with the values the `.dark` block redefines.

| Token | Value | When to use |
|---|---|---|
| `--scrollbar-thumb-rest` | rgb(235 245 245 / 0.17) | the scrollbar thumb at rest in dark |
| `--scrollbar-thumb-hover` | rgb(235 245 245 / 0.4) | the same with the pointer on the thumb |
| `--background` | oklch(0.21 0.005 197) | the app background in dark |
| `--foreground` | oklch(0.948 0.002 197) | the text in dark |
| `--card` | oklch(0.21 0.005 197) | cards in dark |
| `--card-foreground` | oklch(0.948 0.002 197) | the text on cards |
| `--popover` | oklch(0.251 0.007 197) | menus in dark |
| `--popover-foreground` | oklch(0.948 0.002 197) | the text of menus |
| `--primary` | oklch(0.523 0.088 183) | the primary color in dark (Homun green, tuned for >= 4.5:1 contrast with primary-foreground) |
| `--primary-foreground` | oklch(1 0 0) | the text on the primary color |
| `--primary-hover` | oklch(0.4604 0.0775 183) | the green button under the pointer |
| `--primary-text` | oklch(0.803 0.081 186) | green words on the page: links, counters, “connected” |
| `--secondary` | oklch(0.337 0.011 197) | the secondary background |
| `--secondary-foreground` | oklch(0.948 0.002 197) | the text on the secondary background |
| `--muted` | oklch(0.251 0.007 197) | the muted background |
| `--muted-foreground` | oklch(0.745 0.012 183) | the grey of second lines |
| `--accent` | oklch(0.28 0.007 197) | the highlighted menu item |
| `--accent-foreground` | oklch(0.948 0.002 197) | the text on the highlighted item |
| `--destructive` | oklch(0.764 0.114 25) | destructive actions |
| `--destructive-foreground` | oklch(0.21 0.005 197) | the text on destructive actions |
| `--destructive-soft` | oklch(0.285 0.036 25) | the background of an error block |
| `--border` | oklch(0.3 0.007 197) | hairlines in dark |
| `--input` | oklch(0.379 0.011 188) | the border of fields |
| `--ring` | oklch(0.523 0.088 183) | the focus ring |
| `--waiting` | oklch(0.798 0.114 81) | the amber of “waiting for you” |
| `--bubble-user` | oklch(0.306 0.027 177) | the user's bubble: a dark green just lighter than the background |
| `--bubble-user-foreground` | oklch(0.948 0.002 197) | the text in the bubble |
| `--chart-1` | oklch(0.488 0.243 264.376) | charts and status dots |
| `--chart-2` | oklch(0.803 0.081 186) | charts |
| `--guide-good` | oklch(0.803 0.081 186) | the green of guide texts |
| `--chart-3` | oklch(0.769 0.188 70.08) | charts |
| `--chart-4` | oklch(0.627 0.265 303.9) | charts |
| `--chart-5` | oklch(0.645 0.246 16.439) | charts |
| `--sidebar` | oklch(0.239 0.006 197) | the left sidebar |
| `--sidebar-foreground` | oklch(0.948 0.002 197) | the text of the sidebar |
| `--sidebar-primary` | oklch(0.523 0.088 183) | the sidebar primary |
| `--sidebar-primary-foreground` | oklch(1 0 0) | the text on the sidebar primary |
| `--sidebar-accent` | oklch(0.337 0.011 197) | the highlighted sidebar item |
| `--sidebar-accent-foreground` | oklch(0.948 0.002 197) | the text on the highlighted item |
| `--sidebar-hover` | oklch(0.288 0.007 197) | a sidebar row under the pointer |
| `--sidebar-border` | oklch(0.3 0.007 197) | the sidebar hairlines |
| `--sidebar-ring` | oklch(0.523 0.088 183) | the focus ring in the sidebar |
| `--bot-dot-c1` | oklch(0.76 0.2 45) | dots in dark: a brightness you can see (≥ 3:1) |
| `--bot-dot-c2` | oklch(0.81 0.24 355) | dots in dark |
| `--bot-dot-c3` | oklch(0.72 0.17 155) | dots in dark |
| `--bot-dot-c4` | oklch(0.71 0.19 255) | dots in dark |
| `--bot-dot-c5` | oklch(0.82 0.16 90) | dots in dark |
| `--bot-dot-c6` | oklch(0.71 0.12 195) | dots in dark |
| `--bot-dot-c7` | oklch(0.67 0.01 80) | dots in dark (c7 used to be black on black) |
| `--team-gray` | #9aa4a2 | the color of a team in dark |
| `--team-red` | #f0857b | the color of a team in dark |
| `--team-orange` | #eb9560 | the color of a team in dark |
| `--team-ochre` | #d8ad48 | the color of a team in dark |
| `--team-sky` | #6bbbe0 | the color of a team in dark |
| `--team-blue` | #86aaf5 | the color of a team in dark |
| `--team-violet` | #b59af0 | the color of a team in dark |
| `--team-pink` | #ec8bb7 | the color of a team in dark |

## Components

### stack
The layout column: children one under the other at the distance of a closed variant of the tokens — `gap` tight 8 · block 16 (default, between blocks) · chat (`gap-chat-gap`, as between two messages) · section 32 · none. This is the piece that removes layout `className`s from pages: outside `components/ui/` the distance between blocks is no longer decided. Do not use it for rows (that is Row) or to contain what must scroll (the page shell decides that).
Gallery: impaginazione.

### user-bubble
What the person wrote, on the right of a chat: the soft green bubble (`--bubble-user`), `text-chat`, `rounded-menu`, as wide as its words up to 84% of the column. `dir` follows the first letters. The objective of a mission is one of these: the person asked for it.
Gallery: card-missione.

### row
The layout row (NOT the list row: that is ListRow): children side by side, aligned once for all (`align` start · center · baseline · stretch) and at the distance of a closed variant — `gap` tight 8 · item 12 (default) · block 16 · section 32 · none; `wrap` to wrap. Whoever writes “flex items-center gap-3” outside ui/ is rewriting this piece.
Gallery: impaginazione.

### text
The catalog text: eight of the ten token sizes (page 24 · title 20 · body 14, the default · chat 15, the main line of a request and of a right column · small 13 · caption 12 · label 14 at weight 400, for section titles only · reading 16), each with its own line height; `text-bubble` (16/23) belongs to the first-run guide; `text-chat` (15/22) is also the size of the chat messages, titles and rows — the chat declares it where a message starts (`BotMarkdown`, the user bubble) and the team summary inherits it from its row; `tone` normal · grey (second lines) · error · success · waiting · working (blue, matching the working state sign) · the app ink (`primary`); `weight` the three theme weights (400 · 500 labels and row titles · 600 titles); `truncate` for the line that gets cut. Outside ui/ you no longer choose a text size with className. The tag is what the text really is — `as`: p (the default) · span · div · label (with `htmlFor`) · h2 · h3 · strong · li · figcaption · legend; `size="inherit"` when the size comes from the parent; `shrink={false}` when it must not shrink (no `min-w-0`): with the props above, the classes are the ones above.
Gallery: testo.

### app-logo
The logo of a catalog app: the repo file (or a data: URL), and when it is missing the initial on a muted tile — never an emoji. The size is given by whoever renders it with `className` (size-8 in rows, size-10 in card headers); the radius and the dark-theme background live in lib/app-logos, in one place.
Gallery: identita.

### avatar
The bot mascot: the REAL drawing of bot/Bot (the five families h-creature · h-robo · h-device · jelly · pixel, the mascot palette --bot-c*), at the closed sizes `size` sm 20 · md 24 (default: the row — the house of the ListRow sign — and the right column; approved mockups of 27 December 2026) · lg 40 (headers) · xl 64; `state` changes eyes and antennas, `label` makes it an image with an accessible name, `title` is the text the pointer reads (the bot's name when the row does not say it), `track` false and `dimmed` as the drawing takes them. Do not redraw the mascot outside here and do not confuse the palettes: the status DOT is BotDot.
Gallery: identita.

### bot-dot
The dot of a bot's color: 8 px, tinted from the `--bot-dot-c1…c7` palette (R5: contrast ≥ 3:1 on the row background, in light and dark) — NOT from the mascot palette. The bot's name stays in the text color: the bot's color lives here.
Gallery: identita.

### icon
The catalog icon: Lucide ONLY, in the shapes of the approved mockups where `ui/glyphs.ts` has them (same names, built with `createLucideIcon`; import those from there, everything else from lucide-react), with the size written by the piece — `size` sm 18 (default: rows, buttons and headers) · lg 20. Without a size lucide draws 24, and the theme rule is that the size is always written: outside ui/ it is no longer written, this piece writes it. aria-hidden by default: the accessible label lives in the control that carries it.
Gallery: testo.

### grid
The layout grid: children in equal columns (2 by default, or 3 · 4 · 6) at the token distance (`gap` tight 8 · item 12 · block 16 default · section 32). Library cards and column tiles are composed with this, not with a grid written in the page.
Gallery: impaginazione.

### ModelPicker
The combobox with search for picking a model by hand: each row shows id, context window, the vision/reasoning/no-tools labels and the $/M price; you can type a free id and confirm with Enter; `pillTrigger` reduces it to a pill that opens the list. Do not use it where models come from providers still to connect (that is ModelSelect, which offers “Connect another source”), nor as a generic text field.
Gallery: impostazioni-routine.

### ModelSelect
The model selector: a closed row that looks like a Select (32 px, the 20 px mark of the source and the name of the model) and a menu 380 px wide with ONE list of rows, 36 px each. The first view has what “no model” means there, “Already in use”, “All sources” with where each one is, and “Connect another source”; a source opens its models on two lines (name, then price, images, reasoning, tools, each only as far as the data tells); the search on top looks in every source and says where each model comes from. Arrows and Enter move and choose, → enters a source, ← goes back, Esc closes. At the foot “How much it reasons”: a Segmented up to four words, a Select beyond. In a narrow place pass `popoverClassName` with the width: names stay whole and the place shortens first. `noneLabel` names the empty choice. Do not use it for lists outside connected providers (ModelPicker there), nor as a generic select (ui/select).
Gallery: impostazioni-modelli, chat-pannello.

### button
The single button of the interface: primary/secondary/ghost/destructive, 32 px high (`md` and `sm` are the same height), radius 9, 14 px at the sides, 18 px icons at 7 px from the text. Only primary is filled: secondary and destructive have a thin border, destructive says it with the red WORD, ghost has nothing until the pointer is on it. `icon` is a 32 px square with radius 8 (with aria-label), without a border when it is `ghost`, the usual choice; `asChild` dresses a link. Disabled is the same button at 45%; while it works (`aria-busy`) it stays at full opacity. `link` is the WORDS button: an action inside a sentence or a link in text, with no box, the size and color of the text around it and a line below that darkens on hover. `surface` no longer changes anything: the button is the same on a page and inside a card. Do not use it for clickable rows of a list (FlatRow), menu items (dropdown-menu) or to write buttons by hand.
Gallery: da-approvare (Allow pill, destructive Reject), dialogo-nuovo, card-in-chat (link), scelta (the secondary on the card: surface="card").

### column-head
The 46 px row at the top of EVERY column (sidebar, chat, team, pages): it is the window drag strip, marked `data-col-head` so the probe recognizes it. The right panel keeps the same strip at 48 px (`h-12`, the bot row of the panel: mascot 20 · model pill · ⋯ · ✕), with its content starting below at `pt-12`. A wide page (Library, To approve) has its large title there instead: the strip is marked `larga` and its height is that of `.wide-head`. Do not use it for content rows or outside the top of a column; every control inside carries `no-drag`.
Gallery: chat, barra.

### data-table
The single table (“Connected”, “Usage and costs”, “Activity”, Log): grey `text-body` headers in normal weight, `text-body` cells with 9 px above and below, `text-small` second lines, a hairline under every row, right-aligned columns flush with the edge, no wrapping (`table-fixed` with a `<col>` per column and `truncate` with the full title on hover), horizontal scrolling INSIDE the table. `Cell` for the one-line cell, `CellStack` for the two intended lines. Use FlatList for lists without columns. For Markdown in mission cards, the reading variant uses natural column widths, wrapping cells and sticky headers inside the keyboard-accessible document scroll area. The original text remains available throughout review.
Gallery: plugin-collegati, impostazioni-uso.

### dialog
The modal dialog (Radix): radius 16, a thin border, the dialog shadow and a light veil (`--color-veil`). 24 px of padding, 20 at the bottom, 18 px between header, body and footer; `text-title` title, `text-chat` grey description; never taller than the window (scrolls inside). ✕ is the 32 px icon button in the corner. The default width min(32rem, 100%-2rem) is really replaced by the caller's max-w. Do not use it for full-area pages (PageShell) or for menus anchored to a button (dropdown-menu); the dialog, its veil and menus pierce the drag strips.
Gallery: dialogo-nuovo, impostazioni-generali.

### dropdown-menu
The popup menu (Radix): radius 10, thin border, 4 px of padding, items 32 px high in `text-body` with radius 8, 10 px at the sides, 18 px icons and 2 px between one item and the next, so two hovers never touch. Destructive variant (the red word), checkbox and radio with a drawn mark, `text-small` grey group labels, shortcuts; separators stay only between actions of different kind (such as Delete); it stays inside the window (collisionPadding 12). Do not use it for always-visible actions (button) or for tabs (UnderlineTabs).
Gallery: chat (the «Ragiona» menu — “Reason”).

### side-panel
The right column, whatever it shows. `PanelColumn` is the frame: one line of tabs (`panel-tabs`), one line under it (`PanelSearch` for a list, `PanelSegments` for the views of one place, `PanelBack` inside a thing) and `PanelBody`, which scrolls: 8 px at the sides for lists, 16 when it is read (`reading`). `PanelGroup` is a title that folds, or that leads to the whole list when it has no `open`; `PanelTitle` is only a title, with a `PanelToggle` at its end. `PanelList` holds the `PanelRow`s: two lines for what is alive (name, detail, time), one line for what is over, a menu that takes the place of the time, and a live screen (`PanelScreen`) hanging below. `PanelStrip` shows two `PanelSheet`s and the way to all of them. Inside a job: `PanelAsk` for what was asked, `PanelSteps` and `PanelStep` for what it did (a step that failed always says so), `PanelFacts` for name and value, `PanelStatus` at the foot with the one thing you can do, or `PanelFoot` with the field and a `PanelNote`. `PanelAlert` is the only shape for what is wrong or going on, `PanelEmpty` the only one for nothing, `PanelWaiting` for what is still being read. Never two of them for the same fact. `WorkChip` stands in the chat for a bot that works or worked, and opens it here. Do not use it for the detail beside a page (PageShell `panel`). In a detail column, `PanelPin` holds the head while the rest scrolls, `PanelSection` is a small title with its command at the right end (`onToggle`: it folds), `PanelItem` one line with what you decide about it on the right, `PanelSelect` the small choice, as wide as the word it shows. `PanelSegments` with `tabs` is a tablist with the arrow keys.
Gallery: colonna-destra.

### side-list
The pieces of the left column. `SideSection` is a group of rows, 14 px below what comes before (`first`: nothing above). `SideEdit` holds the field while a name is being written: in the row, or with `title` where the title of the new section will be. `SideAction` is the word at the end of a row (“Restore”), which shows with the pointer or the keyboard. `SideUndo` is the dark bar of what was just deleted, above the foot of the column. Do not use them in a page or in the right column (side-panel). `SideTitle` is the small title of a section that folds, for the bar of the Settings.
Gallery: colonna-sinistra.

### panel-tabs
The first line of the right column. `PanelTabs` shows the open tabs, each with its icon: the active one has a thin ring, and from the third tab on the others keep only the icon. Under the pointer the icon of a tab that can be closed becomes its ✕, in the same place, so nothing moves; Delete closes it from the keyboard. A `PanelCount` says how many wait for you, a dot says if the computer is on. The plus adds what is not open. `PanelTabsEnd` widens the column and closes it.
Gallery: colonna-destra.

### job-sign
The one sign of a job, 16 px, wherever a job is listed: `waiting` amber, `running` turning (still with reduced motion), `queued` dashed, `done` a grey tick, `failed` red, `cancelled` a grey dash, `alone` done with a permission of yours, `unsure` to be checked. Every state has a shape of its own, so colour is never the only difference, and `useSignNames` gives the words.
Gallery: colonna-destra.

### chat-head
The line on top of a chat, 46 px: the mark and the name on the left, the commands on the right, with the chat scrolling under its veil. The name truncates; the commands never do.
Gallery: colonna-destra.

### screen
`ScreenFrame` holds the picture and nothing else, always 4:3 like the real desktop (1280 by 960): any other shape draws black bars. The primary border and ring indicate control. `ScreenBar` is the line under it: a dot, the state in words, then the actions. `ScreenStill` marks a disconnected view in greyscale. `ScreenPlace` takes the place of the picture in the same shape, with a title, a line and one action, or a `ScreenSpinner`. The detached window uses the same spinner in its smaller viewport.
Gallery: schermo.

### card
The catalog surface: ONE shape only — `rounded-surface`, thin border, page background, NO shadow — for chat cards and grid cards. The inner padding is a closed variant (`padding` block: 16 above and below, 18 at the sides, by default · none for whoever decides it themselves); the content rhythm is decided by whoever fills it (Stack). `soft` is a grey ground without a border, for what explains a choice (what a team does alone). Do not use it for lists (flush rows: ListGroup) or for menus (popover).
Gallery: superfici.

### filter-chips
The filters of the toolbar, in THREE closed variants that look like the tabs: `Scelta` (single choice with the count: the chosen one has a thin border and no background, not even under the pointer; the others are grey words) · `Menu` (the button “Bot: all ▾”, 32 px, with its border) · `Interruttore` (turns a filter on, “Archived”, with the look of a choice). `variant="quiet"` no longer changes the look; `FilterChipsRow` is the row of the side panel. They are FILTERS: choosing a setting is Segmented; the counts are brought by whoever uses them.
Gallery: ricerca.

### chat-card
ChatCard fills the chat column. The default and waiting surfaces use a thin border, a 14 px radius and 16 px vertical and 18 px horizontal padding. Blocks sit 10 px apart. An optional warning precedes the header. The header accepts a logo, an initial or an icon, a 15 px semibold title, a wrapping grey subtitle and an optional note on the right. Actions wrap in a row with an 8 px gap. Use `inLinea` for a short proposal with a single decision. It uses an 18 px icon, a medium title, a 13 px second line and right-aligned actions with 14 px gaps. The actions move below the title when the column narrows.

ChatSurface provides the background alone. The error tone uses the same soft surface as Notice. The match tone highlights a search result. CardBlock groups details such as draft text and command arguments on a soft surface with a 12 px radius and 14 px vertical and 16 px horizontal padding. Its waiting tone uses amber text.

The active approval request stays attached to the composer. Its transcript entry points to it.
Gallery: card-in-chat, card-corpo, card-routine, card-regola, scelta.

### proposal-card
ProposalCard uses ChatCard for app connections, MCP servers and plugins. Keep the warning, heading, permission details, reason, setup form, outcome and actions in that order. Use 4 px gaps between the small grey permission lines and the standard 10 px between blocks. Keep commands, destinations and access details readable before consent. Use a filled Notice for failures and TechDetails for the original diagnostic.
Gallery: proposta.

### tag
The small status words next to a title (“token expired”, “waiting for confirmation”): body text in the color of its tone (`tone`: neutral, the default · waiting · error · success), with no box. It is only read: it is not a button (Button), not a filter (FilterChips).
Gallery: tag.

### disclosure
THE SYSTEM ROW THAT OPENS in chat: compact (`text-small`, normal weight, grey), as wide as its column, left-aligned, 32 px high with radius 8 and the hover of every row; the mark · the text that truncates · the small grey metadata (the time) at the far right · the arrow when there is something to open. `Disclosure` is the button of whoever manages the state: `aperto` goes into aria-expanded, `apribile` shows the arrow, `tone` colors the mark; without metadata or arrow it is the row that moves focus elsewhere. `DisclosureSummary` is the `<summary>` row of a native `<details>`: inside Notice, without the browser triangle, with the same hover. `DisclosurePlain` is the plain `<summary>` of what is optional («Altre scelte», «Prove», «Dettagli»): grey `text-chat` words, no icon, a 22 px line that hangs 8 px outside the text on each side, the hover of every row and the focus ring; the browser triangle is hidden. Do not use it for messages (that is the rendered text) or for list rows (ListRow).
Gallery: card-corpo, missione.

### code
THE CODE of chat, in monospace at the second-line size: the line that does not wrap and scrolls horizontally (a block `<code>`: the command to approve, the file to write), the block that wraps and scrolls inside itself (`aCapo`, a `<pre>`: the text for the model, the technical details), the piece inside a sentence (`inline`: the schedule in parentheses). It has the look of a field: thin border, radius 10, 12 px at the sides; `tone` changes only the inline piece (grey with `muted`). Margins and maximum height are decided by whoever places it (ChatCard, Stack, `className`). Do not use it for table cells (DataTable) or for monospace fields (Input).
Gallery: card-corpo.

### tech-details
THE TECHNICAL DETAILS, closed: the card speaks in words, the technical name (the tool, the action, the REASON for the error as it arrived from the daemon) lives here — a row that opens (“Technical details”, grey in caption) and, below, the code block (Code). The text is always as it is, never translated; the user gets the catalog sentence. `etichetta` changes the row that opens, `aperto` shows the details without a click. It is the only place where the interface shows raw technical text.
Gallery: card-corpo.

### choice-row
THE CHOICE ROW of a question in chat (the question card): one possible answer, at least 32 high (`min-h-control`; 38 with one line of text), with the border and radius of a button, the LETTER (or the mark) in the 20 square in front. Three closed states: normal (the hover of every row) · `scelta` (multiple-answer questions: the background of a selected row, and `aria-pressed` says so to the keyboard) · `primaria` (the answer the bot recommends: solid green — only in single-answer questions). It is a `<button>`: the focus ring only from the keyboard, the system one. It is not ListRow (the row that opens), Segmented (the choice in a pill) or Button (an action). The FREE answer below the choices is Input `dashed` with a Button secondary `surface="card"` next to it, and the rows sit in the ChatCard column 8 px apart.

In the first chat, `example` puts a muted example below the topic and a chevron on the right. The row uses 12 px of vertical padding, 16 px on each side and the field radius. The gallery shows it in `prima-chat`.
Gallery: scelta.

### page-toolbar
The page toolbar, FIXED above the body: `ricerca` (SearchField) on the left · `pillole` (FilterChips) next to it · `vista` on the right (the tabs, the representation switch — ml-auto). The row is at least 32 high, 10 px between its pieces. The page fills it, it does not draw it: the wrapper with the margin comes from PageShell, the toolbar comes from this.
Gallery: ricerca.

### team-board

The map of a team opens from «+» in the right column and closes with «Torna alla chat». It shows the coordinator above the specialists and uses the existing team overview and pending approvals. The detail panel shares the available width with the map. At narrow widths it takes the whole area. Escape returns focus to the selected card. The map and chat use the same one-time approval actions.

Both composers are the composer piece. The model panel changes the bot’s saved model. A specialist selection starts a separate draft and adds a mention on send. The conversation remains visible to the team. Local attachments stay in the coordinator draft. Leaving a team still discards remote copies.

The component gallery includes the team-board scene in both themes.

### search-field
THE ONLY search of the app: the 16 px lens and the text in a 34 px house with the look of a field (thin border, radius 10), width 72 by default (whoever uses it widens it with className); `compact` fills the width it is given, shrinks with it and keeps the system cross that empties it; `bare` drops the house where the field is already the header of its container (the Search window: 18 px lens, 15 px text, 32 high). The border turns green while you write in it. Enter calls `onEnter` (in the settings it opens the first matching section or bot). The value is controlled; the testid goes on the FIELD (the probes look for it); the placeholder and the accessible name are brought by whoever uses it. Writing a search field outside here is forbidden (C4 guard).
Gallery: ricerca.

### team-look
The icon and color of a team, its own and not the coordinator's face. `TeamMark` is the sign: an 18 px lucide icon with a 1.7 stroke in the color of the team (`--team-*`), the people icon in the text color when nothing was chosen; `boxed` puts it in a 28 px square tinted 12% of the same color. `TeamLookButton` is the boxed sign you click, 32 px, next to the name of the team. `TeamLookPicker` is the panel it opens, 316 wide: search, 48 icons in rows of eight, no color plus eight, and the way back to nothing chosen. Every click saves at once and the panel stays open; arrows move among icons and colors, Esc closes. No green among the colors: in the sidebar green means that something waits for you. Do not use it for bots, which keep their portrait.
Gallery: squadra.

### composer
The writing field of a chat and of a team. `ComposerFrame` is the surface (radius 18, thin border, darker while you write), with the attachments in `top`; `request` is what an agent waits for, `ComposerRequest`: one row with the portrait, the sentence and the answers on the right, and under it what must be read before answering (a command, a file), in the DOM before the answers and outside the form, so nothing in a request can send the message; `ComposerLine` is the whole field on one line, for writing beside the chat; `ComposerField` is the text, alone on its line, growing up to eight lines; `ComposerBar` is the one row of commands, with what sits on the right in `end`. In the row: `ComposerPill` for a choice that opens a menu (who, how free, which model), `ContextRing` for the space of the conversation (amber from 85%, only a dot when the capacity is unknown, nothing before the first answer), `ComposerSend` (grey until there is text) and `ComposerStop` (in place of Send while the bot works; both when something is written). Under 540 px the pills keep the icon and lose the words. The model panel opens with the `composer-panel` class, against the right edge of the field and never under a floating column.
Gallery: campo-scrittura.

### search-window
The Search window: 600 wide, the field as its header (`SearchField bare` and the ✕, a line below), then the groups of results, which scroll. `SearchGroup` is a grey `text-label` title with its ListRows 4 px apart (16 between groups; `live` reads the title aloud when the count changes); `SearchNote` is the sentence that takes the place of the rows while searching or when nothing is found. The arrows move from the field to the results and back, Esc closes. Do not use it to filter a page (SearchField in its toolbar), nor to search inside an open chat (floating-search).
Gallery: finestra-ricerca.

### segmented
The EXCLUSIVE choice in a thin frame, 34 high (h-row-side), radius 11 outside and 8 inside: choosing a setting (“System · Light · Dark”). As a filter it is used only where the approved mockups draw it so — the categories of the connectors and of the skills in Plugins; the other filters are FilterChips. Radiogroup with the accessible name, the active item on the background of the selected row, each reachable with Tab; `fill` divides the width. `SegmentedFit` is for a list that can be longer than the page (the categories in Plugins): the entries without room go in a menu at the end, so none is ever cut. It brings to the catalog the piece Settings used to call SettingsSegments.
Gallery: campi.

### identity
Who a page is about, at the top of it: `Identity` with `mark` (a 64 px portrait), `name` in 20/28 semibold, one grey sentence of 15 and, on the right, the button that changes its look. `compact` is for a team: its icon, a medium name and a sentence of 13. Do not use it for a row in a list.
Gallery: modulo.

### choice-cards
One choice among a few that need a sentence each: how much the bots do alone, the autonomy of a team. Cards 8 px apart, radius `rounded-choice`, 16 px at the sides and 11 above and below, the name in `text-chat` 500 and its sentence in `text-small` grey. The chosen one has the green border, 2 px drawn inside, so nothing moves. A radiogroup with a name. Without a sentence it is a Segmented.

In the new bot dialog, `radioName` groups native radio inputs so Tab enters the group once and the arrow keys change the choice. Each label has 10 px of vertical padding and 14 px on each side.
Gallery: modulo.

### switch
The switch, ONLY for on/off (exclusive choices are Segmented): role switch with the accessible name, 36 × 22 track with a 16 px white knob 3 px from the edges, green when on; the target is 40 × 34, with an invisible area around it. In a row it is the right-hand action together with Button secondary sm.
Gallery: campi.

### textarea
The text area, twin of Input: the same field classes (FIELD_CLASS), and the height is NOT fixed — it grows with the text. The minimum height is a closed variant: `min` sm 64 (default, the description) · md 96 (the message to confirm) · lg 160 (long instructions). resize-y, never horizontally. `surface="card"` says it sits INSIDE a chat card (the draft being edited of DraftCard): it is the same field.
Gallery: campi, scelta (inside the card), card-in-corso (the draft being edited).

### field
The label with its field: `label` (`text-body` 500, linked with htmlFor, 6 px above the control) · the control in `children` (Input, Select, Textarea…) · `aiuto` (the sentence that explains, below, grey) · `errore` (in words below, in the destructive color with role alert — and when it is there, the help steps aside). Pages no longer write the label-field pair by hand.
Gallery: campi.

### empty-state
The empty state: the title, the SENTENCE that says what to do (the description that no longer sits under the page title goes here, or in the field help) and the optional action that solves it. No icon. Centered, 96 px of air above and below, the sentence at most 46 characters wide.
Gallery: superfici.

### step-line
A line of a list that is read, not opened: the numbered step of a plan or the row of a checked delivery (approved mockups of 27 December 2026). A 20 px house holds the number or the sign (the green check in `primary`, the amber `Info` of `waiting`), the text is `text-chat`, 12 px between house, text and note, 8 px above and below (a 38 px line); `nota` is the grey `text-body` note on the right that never shrinks: what the code knows of a check («Verificato» only when the person confirmed it, here or before a correction), a Switch, a command. StepRow is the line whose mark says a state; ListRow is the row that opens. `StepLineMore` holds what goes under a line, flush with its text: a finding, the proofs, a decision to take.
Gallery: missione, card-missione.

### list-group
The group of flush rows: the group title (`text-label` grey) with the action on the right and, 4 px below, the rows. Still rows are divided by a hairline, clickable rows by 4 px so their hovers never touch — NO grey box around the rows, neither in pages nor in Settings. `inset` starts the title on the text of the rows (12 px in): for clickable rows, as in Activity. The distance between one group and the next is decided by whoever lists them (Stack gap-section).
Gallery: elenchi.

### list-row
THE list row of the app, one object for every list: `segno` (icon, logo, dot or mascot, in a house at least 24 wide) · `titolo` (`text-chat`, truncates) · `sottotitolo` (the grey line) · `metadato` (the grey datum in `text-small`, on the right) · `azione` (Button secondary, or Switch only for on/off) · `below` (what sits below, at the title's abscissa). `clickable` makes the row a button: radius 10, 12 px at the sides, 9 above and below, title 500, hover on the whole row. A still row is a settings row: title 400, 13 px above and below, 20 px before what sits on the right, no hover.

Search uses `naturalSign` to leave a 12 px gap after the actual mark, 18 px wide for a team and 22 px for a bot.
Gallery: elenchi.

### step-row
The pieces of the first-run guide. `GuideStep` is one step: `text-page` title 600, grey sentence 6 px below, 24 px between blocks, `text-chat` text. `StepRow` is a line with its state: a 20 × 22 slot, 12 px gap, 8 px above and below, `text-chat` title, detail in grey `text-small`. The mark says the state by shape too: green check (done), three dots in the waiting colour (missing), 13 px ring that turns (running), dashed ring with a grey title (todo), dash (skipped). A step that failed looks like one still to do: the alert above the lines says what happened, and a hidden word says the state to a screen reader. `StepAlert` says what did not work, with the button that solves it on the right. `ServiceMark` is the initial of a service in a 32 px bordered square. Do not use StepRow for a list that opens (ListRow).
Gallery: passi.

### flat-list
The flush rows: `FlatList` is the list with the hairline between rows (`bleed` adds `-mx-row-inset` so row backgrounds hang 8 px outside L and R), `FlatRow` the row (leading in a slot at least 24 wide, title `text-chat` weight 500, grey subtitle `text-small`, trailing on the right; min-h-row 52 with leading, 40 without). No background, no box: hover only where you click. `compact` (panel rows): 34 px (`h-row-nav`), 16 px muted leading icon on L, `text-body` weight 400 foreground title, `text-caption` muted `tabular-nums` trailing on R; `inset` applies `rounded-control px-row-inset` so glyphs stay on L/R while hover hangs 8 px outside. Optional `detail` renders an expanded block 4 px below the row (`mt-1`), 8 px before the next row (`mb-2`), background hanging 8 px left of L and ending on R (`mr-row-inset`), with text aligned to the parent row text (`pl-8` with leading icon, `pl-row-inset` without). Do not use it where columns are needed (DataTable) or real cards (`rounded-surface bg-card`). Activity rows (commands, file actions) show what the bot did in words (the model's `description`, else the command label, else "Wrote file.md"); the raw command is in the detail, in monospaced `pre` blocks that wrap. Success prints nothing on the right; only `errore` (destructive) and `ucciso · perso · scaduto` (muted) do. A row with a second line (who did it: a helper, another bot) stays `compact`: the `subtitle` is `text-small` muted and the row grows to its content — the same 6 px above and below (`py-1.5`) — with icon and trailing still centered on the first text line (`h-5`, `self-start`); a one-line row stays at 34.
Gallery: impostazioni-cassaforte-plugin, plugin-server.

### input
The text field of the interface: 38 px (`h-field`), radius 10, thin border, body text; while it has the focus the border is green, with no ring; a field in error already has a red border, so there the focus is a ring of its own. FIELD_CLASS is shared with Select and Textarea. Do not use it to pick models (ModelPicker/ModelSelect) or to write local field style: at most the measure (`h-control-sm`) and the width. `dashed` (K4a) is the dashed border: the FREE answer below the choices of a chat question (“Write your own…”), a field that is not one of the choices.
Gallery: impostazioni-approvazioni, impostazioni-modelli (connection sheet), scelta (the free answer).

### notice
Notice displays a system event in a row at least 32 px high. The icon is 18 px and the gap is 10 px. The default text is small and muted. Use `size="body"` for a 14 px event line. The optional repeat count follows the message. Grouping and counting live in lib/notice-rows.ts.

Use `fill` with `tone="warning"` or `tone="destructive"` for an alert. The soft box has a 12 px radius, 14 px vertical and 16 px horizontal padding, and 14 px gaps. Only the sign carries the amber or red tone. The main message uses 15 px text. Use `description` for a verified consequence or next step in muted 13 px text and `action` for remedies on the right. Actions wrap below the message when necessary. Chat also identifies warnings and errors with TriangleAlert and CircleAlert on neutral rows.
Gallery: avvisi, chat-avvisi, card-in-chat.

### page-header
The header of a full-area page: back · icon (18, grey) or logo (24) · title in `text-chat` 500 · actions on the right, from edge to edge on the 46 px row with a hairline below; the description sits below, on its own line. The header decides the measures, not whoever uses it. Do not use it for the column headers of chat, sidebar and panels (ColumnHead without PageHeader there); controls in the actions carry `no-drag`.
Gallery: plugin-lista, documento.

### document-page
The TEMPLATE of the Library document: shell at `reading` width (744 — the document is READ), the header of every page, level 30 above the list. The index can live in the fixed toolbar; the body is the rendered document.
Gallery: gusci.

### detail-column
The RIGHT COLUMN of a page (mockups approved on 29 December 2026): `DetailColumn` with the title of what is open (`text-body` 500, truncates; a string is the accessible name of the column), the ✕ (ghost icon button, 32, “Chiudi la colonna”), `end` for the commands of the thing before the ✕, a hairline, and below the body that scrolls: 16 on the left, 14 above, 20 below, its blocks 14 apart. `foot` holds what must stay in view under the scroll, such as the field to ask the bot. Wide `--panel-width`; under 860 px of area it lies over the page (styles.css, `.page-panel`) instead of squeezing the list. Its head is a ColumnHead named `colonna` (46). Pass it to `PageShell`/`ListPage` as `panel`, or to `WidePage` as `detail`. The plugin's column (PluginCard) pins on top of the scroll, in one block with its own ground (`sticky top-0`), what must not scroll away: the mark at 32, the grey line, the «Acceso» switch and the tabs; the tab under it scrolls.
Gallery: gusci.

### detail-page
The TEMPLATE of the detail page of a thing (plugin, server): the list page header with “back”, icon or logo, title and actions; the SAME `page` width (the detail page is no narrower than the list that opened it); its tabs in the toolbar; the body with ListGroup sections. It sits at level 30 above the page (20).
Gallery: gusci.

### list-page
The TEMPLATE of the list page (Plugins, Log): header with the title and the main action (`indietro`: the discreet ‹ of a page opened over the chat) → ONE toolbar with the tabs (UnderlineTabs, ONE level) on the left — or the search when there are no tabs — plus pills and view on the right → the scrolling body with ListGroup/ListRow or DataTable. ONE width, `page` (804), or `wide` for tables. No description under the title (the sentence goes in the EmptyState or in the field help), never two toolbar rows. The page is filled, not redrawn.
Gallery: gusci.

### week-board
The days of a week side by side: `WeekBoard` with one `WeekDay` for each day (its short name, 500 on today) and a `WeekStart` for each thing that starts in it, tinted like the person's own bubble. `tight` narrows the padding when the weekend is in view. Used by the calendar of the routines in the Library and in Settings.
Gallery: pagina-larga.

### wide-page
A whole page opened from the sidebar (Library, To approve), on the mockups approved on 29 December 2026: `WidePage` with the name and its search (`PageSearch`, 240, ⌘F), ONE line of tabs with the filters of the open tab at its end (`PageFilter`, `PageViews`), then the content in one column of 860 with 32 at its sides. Rows of two lines (`PageRow`: a mark, a name in 500, a grey line, the time; what acts on the row shows under the pointer), under small grey titles (`PageGroup`: a day, a state). Artifacts are pictures (`PageGrid`, `PageCard`), four on a line and two when the area is narrow. `PageEmpty` says why there is nothing and the one thing to do; `PageIdea` is something ready to be used. What is open stands on the right in a DetailColumn (`detail`). No boxes around lists, no coloured words except amber for who waits for the person and red for what failed.
Gallery: pagina-larga.

### request-card
One request that waits for the yes of the person, open in To approve and in the page of a team, on the mockups approved on 29 December 2026. `RequestCard` says who asks what (`title`), from where and since when (`place`, with `RequestPlace` when it opens the team), then the thing itself, then what to watch out for (`alert`, a PanelAlert), then the answers on one line: the first one filled, the no beside it, `RequestLater` at the end because it decides nothing. What leaves or changes stands in `RequestPaper`, with `pairs` for to whom and about what; a command or a text to read letter by letter in `RequestCode`. One is open at a time, the others are PageRows. Do not use it in the chat (chat-card).
Gallery: pagina-larga.

### page-shell
The shell of every full-area page: `PageShell` (root pinned to the area, fixed header/description/toolbar, scrolling body as direct child of the root, scrollbar on the edge; `panel` is the right column, DetailColumn: with it the page becomes a column beside it and takes the rest of the area) and `PageColumn` (gutter with the page margin, content centered at settings/reading/page/wide with 28 px at the sides, 20 above and 40 below; `inset="panel"` and `inset="panel-scroll"` align right-panel fixed bars and scrolling lists to `--spacing-panel-edge` 20 px on both L and R; K3: `sottoTestata` makes the column start below the floating chat header, 64 px, for the first item of the flow). Do not use it for the column chat and the side panels, and do not center the body by hand: the shell gives the width.
Gallery: plugin-lista, libreria-griglia.

### section
The section: title · action on the right · blocks at 16 px (`gap-block`); from the title to the content 4 px; title in three sizes — `caption` (default) and `body`, both rendered as the grey `text-label`, and `title`. No outer margin: the distance between sections is decided by whoever lists them (`gap-section`). Do not use it as a card (the `className` is for that: `rounded-surface bg-card p-4`) or for lists of flush rows.
Gallery: plugin-scheda, da-approvare.

### select
The common native `<select>`, with the colors of Input and the height and radius of a button (32, 9), its own arrow 8 px from the edge (one grey for both themes), so it lines up with the actions of a row. Do not use it to pick a model (ModelSelect), where search or rich rows are needed, and do not write locally styled selects.
Gallery: impostazioni-approvazioni, impostazioni-generali.

### underline-tabs
The tabs of a page or panel: 32 px high, radius 9, the active one in the foreground with a thin border, the others grey words with the hover of every row, 4 px apart; ONE row only, never wrapping — if it does not fit, it scrolls horizontally without a scrollbar and the fades at the sides say there is more; arrow-key keyboard with a roving tablist. No base hairline. `size` and `variant` no longer change anything. Do not use it for page navigation (that is the toolbar).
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

In the bot summary, `lines="dialog"` uses 15 px text and 9 px of vertical padding. Each label occupies 112 px. When the user supplies a description, the task row lets them edit the instructions that will be saved.

### settings-block

Group related fields with the same horizontal spacing as a settings row. Give each control its own accessible label and let long content wrap.

## Page templates

Every page is a TEMPLATE: a `components/ui/` component that you fill, not redraw. Outside the catalog a page is not drawn: you choose the template and pass it the pieces (rows, sections, toolbar). There are FOUR widths (the target, see Content widths) — `page` for lists, `wide` for tables, `settings` for forms, `reading` for documents and chat — and they do not change with the tab.

```
┌────────────────────────────── page 804 ─────────────────────────────┐
│ header   (PageHeader on the 46 data-col-head row, FIXED)           │
│ tabs     (UnderlineTabs, ONE level — optional)                     │
│ toolbar  (PageToolbar: search · pills · view, FIXED)               │
│ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │
│ scrolling body: ListGroup/ListRow, or DataTable                    │
└─────────────────────────────────────────────────────────────────────┘
```

**ListPage** (list page: Plugins in every tab, Activity, Library › list, To approve, Log): header (title + main action; `indietro` is the discreet ‹ of the page opened over the chat, which the sidebar closes too) → optional tabs (ONE level) → `PageToolbar` → body with `ListGroup`/`DataTable`; `panel` is the right column (DetailColumn) of the chosen row — Activity: a click on a row opens it, and its «Apri la chat» opens the bot's chat on the job; Plugins (approved mockups of 27 December 2026): the tabs «Tutto · Connettori · Skill · Collegati, N» and the search in ONE bar, the rows of «I tuoi» say the state and the bots («Attivo, tutti i bot», red when it does not work) with the action the state proposes («Riaccendi» in the green word), the categories of the catalog are a `Segmented`, and a click on a row opens the plugin in the column. **One** width only, which does not change with the tab. No description under the title: the sentence goes in the empty state (EmptyState) or in the field help. A page with nothing to look for passes no search, tabs or filters, and then has no toolbar. The title of a page of the sidebar carries no icon. In the toolbar, **beyond three choices, the menu pill**: filters with more than three possible values (the routes, the categories) live in ONE `FilterChipsMenu` that shows the chosen value (“Route: all ▾”), not in a row of pills — the toolbar is a single row with the tabs on the left, the search and a few pills; the filter that is not a choice but a way of seeing (“To fix”, “Archived”) is the toggle pill with the count.
**DetailPage** (the detail page of a thing): same header (with “back”), same `page` width, tabs, `ListGroup` sections. It sits at level 30 above the page (20). The detail of a plugin is no longer a page: since the approved mockups of 27 December 2026 it is the column on the right (DetailColumn), and only the gallery shows this template.
**DocumentPage** (the Library document): `PageShell` at `reading` width (744), with the header of every page.
**Settings** (approved mockups of 27 December 2026): the whole window (`DialogContent full`), still a dialog: Esc closes and the keyboard stays inside. On the left 240 px in the colour of the sidebar: “Back to Homun”, the search, the sections as 34 px rows, then the bots. On the right the 46 px head with the name of the section and the ✕, and below it the only part that scrolls, at `settings` width. Under 1000 px the left column hides behind a button in the head. A page is `SettingsPage` (30 px between groups) with `SettingsGroup` and `SettingsRow`: name, one sentence in `text-small` grey, the control on the right, a hairline between rows, no grey boxes. Buttons in rows are `secondary`; one that deletes is `destructive`, a red word. A choice among a few is a `Segmented`, among many a `Select`, and `ChoiceCards` when each needs a sentence. A connected source has its logo on a 32 px tile (`SettingsRow leading`), its state in words and “Open”; adding one is a card at the top of the page, with a `Segmented wide`.
**Sidebar** (approved mockups of 29 December 2026): one row for everything, 32 px (`h-control`), `px-row-inset` 8, `gap-nav-inset` 10, portrait 18 or `TeamMark`, name in `text-body` 400, 2 px (`gap-hair`) between rows. New, Search, To approve, Library and Plugins stay put; only the chats below scroll. The open row has `--sidebar-accent` and nothing else, the row under the pointer `--sidebar-hover`. Only one colour can light up, amber, and only for who waits for you: a 7 px dot at the end of the row, or the count (`PanelCount`) on To approve, on a closed section and on “N more”. Who works has a still grey 9 px ring, who has finished and you have not looked at has a semibold name. Nothing moves. On hover and from the keyboard the ⋯ takes the place of the sign, and on a team the arrow that opens its members takes the place of its icon; the row never shifts. Section titles are grey `text-small` rows of 28 px with a small arrow, 14 px (`pt-side-group`) below what comes before. The main bot stands alone on top, the other pinned rows under “Pinned”. An empty section is not there. Past five rows the rest sits behind one grey “N more” row. At the bottom, under a hairline, your name and Settings.

**ChatColumn** and the chat cards: today's measures — left sidebar (see above) · `reading` 744 centered reading column (`text-chat` messages, 15/22 — documents stay at `text-reading` 16/26; user bubble `--bubble-user` — mint with the normal text color, cards as wide as the column), rows 24 px apart (`gap-6`, one-to-one and team) and the blocks of a message 16 px apart (`BotMarkdown`, `gap-4`; documents stay at 12 px — RC2) · team · right panel. Every column has its own `data-col-head` row at 46 (the right panel is still at 48), fixed with the `.col-head-velo` veil (R2): the transcript scrolls BELOW. Converting the chat is a later phase.

A mission of a team (approved mockups of 27 December 2026) is one ChatCard: the `ShieldCheck` mark, «Missione #N», the coordinator as the grey line, the state as a Tag. The body starts with the words of the person (the card stands for their message), then follows the state: «Ecco il piano» with its steps as StepLines (the plan is free text: the steps are its «1. … 2. …», and nobody is named on the right because the engine does not say who does what), what is checked at the end in grey, and «Avvia», «Modifica», «Annulla»; or «Cosa è stato verificato» with one StepLine per check — the green check and «Verificato» only when the code knows it, the amber `Info` and «Da guardare» when something asks for attention, nothing and «Da verificare» otherwise — the proofs of a row (sources, «Confronta originale», the local revision) behind «Prove», and «Verifica tu» (the switches, «Verifica bozza in locale», then «Accetta consegna») with «Contesta». Cost, delegations and the ledger sit behind «Dettagli»; what waits for the person (an escalation, a reassignment) stays in view. The form that starts a mission is a ChatCard at the end of the chat with two fields («Cosa deve ottenere», «Cosa va verificato alla fine»), everything else behind «Altre scelte», the sentence about the cost in the small description, «Annulla» and «Chiedi un piano».
Gallery: card-missione, missione, missione-modulo.

`PageShell` accepts only `width="reading" | "settings" | "page" | "wide"`.

## Rules

Icons: lucide only, 18 px (`size-icon`, drawn by the piece) in buttons, menus and headers, 16 px (`size-4`) in text, 12 px (`size-3`) only for the side-column section chevrons (`side-chevron`); logos 24 (`size-6`) in rows and headers — the size is always written: without it, lucide draws 24.
No emoji in the interface — figures are lucide icons: consistent with the rest, vector, measurable by the guard.
The focus ring only on `:focus-visible` — it must not appear after a mouse click (`data-focus-from: pointer` in styles.css); a `focus:` class would fire on every focus.
Contrast: text ≥ 4.5:1; bot status dots ≥ 3:1 on the row background, in light and dark (`--bot-dot-*` palette, R5).
Permanent errors with “How to fix” (opens the app's detail page, where configuration and alternatives live); “Retry” stays for temporary ones — retrying a permanent cause is useless (R6).
No arbitrary px in classes: `text-[…]`, `p-[…] gap-[…]`, `rounded-[…]`, `w-[…px]`, factory sizes and radii are forbidden — the tokens decide the measures (design-guard; the exceptions, just one, in design-exceptions.ts).
Colors live in styles.css — in the light and dark theme, with the `--color-*` map: no new color written in the renderer.
Line height is tied to the text size: every size has its own (12/16 … 24/32), `leading-` is not written.
Weights 400/500/600 — text, labels and row titles, titles; bold and light are outside the theme.
The spacing scale is strict 4 px multiples (`0 1 2 3 4 5 6 8 10 12 16`) plus the named distances (`--spacing-*`), with the root at 16; `spacing-scale.test.ts` blocks out-of-scale classes outside the measured exceptions in `spacing-eccezioni.json` (cap: 15).
Scrollbars are 6 px wide in the whole app, drawn by the global `::-webkit-scrollbar` rule of styles.css — a 2 px line at most 40 px long, barely visible, 3 px and darker only with the pointer on it. Never write `scrollbar-width` or `scrollbar-color`: in Chromium they switch the `::-webkit-scrollbar` rules off, and the standard `thin` reserves 11 px instead of the 6 that the fixed columns (`px-1.5`) share with the scrolling body.
No hand-written small caps or letter spacing (`uppercase`, `tracking-` forbidden) — group and section titles use the single `text-label` token.
Dialog titles use DialogTitle as is: text-title, interface font; never text-page or font-display.
Computer uses `Segmented` for Screen, Files, Commands and Terminal. Other panel sub-tabs and filters use the same pill row (`FilterChipsRow` + `FilterChipsScelta` with `variant="quiet"`): identical position, height, radius, typography, padding, spacing and hover.
Panel row hover is inset 8 px (`--spacing-row-inset`) with rounded corners (`rounded-control`), never edge to edge, and stays clear of adjacent row hairlines.
Panel content has one left line and one right line: glyphs sit on them, backgrounds hang outside.
Accent (`--primary`) places: primary buttons, focus (`--ring`: the outline, and the border of the field you are writing in), the switch when on, the marks of a finished step. Never a selected row, a tab or a hover: those are grey.
