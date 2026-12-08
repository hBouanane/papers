# Design review: Papers, seen whole

December 2026. I walked every page in light and dark at 1024px and 1440px. I also looked at Anara's home page, whose
built-in app demo shows the look the user asked for. This review covers the system, not single pixels. The section
"What changed" at the end lists the fixes.

## What makes Anara feel light (the parts worth borrowing)

- **Two greys and white.** The shell is a near-white neutral grey. The panes are white sheets with a 12px radius. The
  pane edge is so faint you barely see it. The grey gap between panes does the separating, not lines.
- **No boxes inside panes.** A table is rows with hairlines between them, with no frame around it. A chat question
  is a soft grey bubble. Nothing sits in a bordered rectangle inside another bordered rectangle.
- **One size of type for the interface.** It is 14px, weight 500 for labels and 400 for text, with a grey for
  secondary words. Headings are few and not much bigger.
- **One control shape.** Round-ended buttons, round icon buttons, a pill-shaped ask box (a `+` on the left, a round
  send button on the right). Hover is a soft grey fill, never a border.
- **Neutral greys.** No blue tint in the greys, so the one accent colour stands out.

What we keep as our own: the blue ink accent, the paper's serif (STIX) for the paper's own words, the covers, the
three themes, the goals and recall pages, and our own icons (Lucide).

## Problems found

### Layout and shell

1. **The reader can crush the paper.** At 1440px with the notes pane and the Ask panel both open, the paper was 2px
   wide and the reader's tools spilled under the notes. The panel's width (605px, remembered) was capped only by the
   window (`innerWidth - 320`). The sidebar and the notes pane were not counted.
2. **Pane edges are drawn twice.** The page sheet has a 1px border on a grey shell. The ask panel and the reader
   panes add `!important` borders on top. The grey gap alone is enough in light mode.
3. **The greys are bluish** (`#f4f5f7`, `#eceef1`, `#e7e9ec`). Next to the blue accent they look tinted and a little
   cold. Dark mode uses the same black for the shell and the page, so its panes blur together.
4. **Two override layers.** `shell.css` and `light.css` load after the area files and re-style the same selectors:
   `.button`, `.sheet`, `.segmented`, `.tool-btn`, `.icon-button`, the composer, the ask bar and the notes page. They
   use `!important` in 20+ places. To find a rule you have to read three files.

### Components

5. **Five kinds of icon button.** `.icon-button`, `.tool-btn`, `.side-btn`, `.lib-ask-tool`, `.reader-tab-add`,
   `.nd-tool`, `.tab-x` and others each had their own size and radius. A long `:is(...)` patch in `light.css` forced
   them round.
6. **Buttons**: the primary is 8px-cornered, but icon buttons and ask boxes are round. Secondary buttons have a
   border, which reads as a box. There are three heights (30, 34, 38).
7. **Cards are boxes inside a box.** `.sheet` is a white card with a 1px border on the white page. Library
   (Continue reading, streak, goals, folder), Goals (finder, goal cards), Settings (every section), Recall (search
   box), the paper page (facts card) and the Library table all draw a frame inside the page's frame.
8. **Inputs** come in three sizes (16px base, 14.5 override, 13 in places). Focus shows both an outline and a ring.
9. **Three ask boxes** (`.composer-box`, `.lib-ask`, `.guide-ask`) are styled separately. They look nearly the same,
   but each carries its own border, focus and shadow rules.
10. **Underlined tabs** on the paper page overflow into the facts card at 1024px ("References" runs under it).

### Type and spacing

11. **Too many sizes.** Titles are 26, 28 and 19px. Body text is 14, 14.5, 15 and 16px. Meta text is 12, 12.5 and
    13px. Weights are 500 and 600 mixed for the same role.
12. **Paper titles in lists** switch between serif and sans from one row to the next (Library table, goal page,
    covers). Inside the interface, titles are now Inter. The serif is for the paper's own text.
13. **Spacing** has no scale: values like 18, 22, 26, 28, 32, 36 and 40 are used for the same "space between
    sections".

### Pages

- **Library**: the table is framed, has a header row in its own band, and paper titles in serif. There are four
  bordered cards in the right column. The streak ring is mustard in light mode.
- **Goals**: the finder is a bordered card. The backdrop pictures behind the page compete with the text.
- **Goal page**: the "What these papers say" list is a framed card. The roadmap card is a box with a tinted box
  inside it.
- **Compare**: fine as a table. The paper-title column and the cells use different sizes.
- **Recall**: the search box is a card around a textarea (box in a box). The idea chips are bordered pills on top
  of a backdrop picture.
- **Map**: the backdrop is strong behind the covers.
- **Settings**: every section is a bordered card, and the "Set up" note is a tinted box inside it.
- **Paper page**: tabs collide with the facts card at 1024px. The facts card is framed.
- **Reader**: the pane widths are not shared (see 1). The reading-progress strip is 6px of solid blue with a
  bordered "you are here" box, the heaviest thing on screen. The notes bar floats well.
- **Ask your library**: good bones. Its borders are forced with `!important` (see 2).

## Plan (foundations first)

1. **Tokens**: neutral greys, a darker shell than the pane in dark mode, and a spacing scale (`--s-1` to `--s-8`).
   Add a radius scale (`--r-sm`, `--r-md`, `--r-lg`, `--r-pill`), a type scale (`--t-xs` to `--t-xl`), `--well`
   for soft areas inside a pane, and one focus ring (`--ring`).
2. **One stylesheet for the shared pieces**, `ui.css`, loaded after the area files. It replaces `light.css` and
   holds the button, the icon button, the field, the ask box (composer), the well card, the floating surface,
   segmented controls, tabs, chips and tables.
3. **Shell** (`shell.css`): panes as sheets with grey gaps. The reader's pane widths come from one calculation, so
   the paper always keeps at least 420px.
4. **Pages** reuse those pieces. No page styles its own button, field or card frame.

## What changed (before → after)

| Area | Before | After |
|------|--------|-------|
| Stylesheets | `light.css` and `shell.css` re-styled shared pieces on top of the area files, with 20+ `!important` | `light.css` is gone; each rule lives in its area file. Shared pieces are in `components.css`, and the frame is in `shell.css` (loaded last) |
| Greys | bluish (`#f4f5f7`, `#e7e9ec`); in dark mode the shell and the panes were the same black | neutral greys; in dark and dim the panes are a step lighter than the shell |
| Pane edges | 1px borders on every pane, some forced with `!important` | light: the grey gap only; dark: a faint edge |
| Reader widths | the panel capped at `innerWidth - 320`; with the notes page open too, the paper could shrink to 2px | one calculation, so the paper keeps at least 440px. The paper pane is fixed to the window, where before it counted its offsets from the page sheet |
| Reader bar | tools spilled under the notes page when the paper pane was narrow | the bar drops the reading figure, the page count and the ring when it lacks room |
| Icon buttons | 8 classes, 22-34px, square and round | one round 32px button (24px small) |
| Buttons | 8px corners, a bordered secondary, 38/34/30px tall | round-ended, a grey-fill secondary, 34/30px tall |
| Cards | white boxes with a border inside the white page | soft grey wells, with no border |
| Library list | a framed table, a header band, serif titles | rows with hairlines and no frame, Inter titles |
| Ask boxes | three separate styles | one look, in `components.css` |
| Labels | several all-caps labels | sentence case |
| Hover | cards, chips and buttons rose or grew | a soft fill; only covers lift |
| Paper page | tabs ran under the facts card at 1024px | the facts card sits above the tabs on narrower screens, and the tabs scroll |
| Progress strip | 6px of solid blue with a bordered marker | a 3px line |
