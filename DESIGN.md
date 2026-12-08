# Design system

A quiet, text-first tool for reading papers: white sheets set into a grey shell, with blue ink as the only
accent. The interface gets out of the way of the papers. See `docs/design-review.md` for why it looks this way.

## The frame

- A grey **shell** holds the sidebar and the panes. Each pane (the page; in the reader the paper, the notes page
  and the Ask/Words/Highlights panel; the "Ask your library" panel) is a white **sheet** with 12px top corners.
- The grey gap between panes (`--pane-gap`, 8px) separates them. Light mode draws no border around a pane. Dark
  modes add a faint edge (`--pane-edge`).
- In the reader, `shell.css` computes every pane's width from one formula. The paper always keeps at least 440px.
- `shell.css` loads last: it decides where things sit, and the area files decide how they look.

## Tokens (`css/tokens.css`)

Surfaces, from the back to the front:

| Token        | Light     | Dark      | Use |
|--------------|-----------|-----------|-----|
| `--shell`    | `#F3F3F2` | `#0E0E0F` | the frame: the sidebar and the gaps |
| `--pane`     | `#FFFFFF` | `#171718` | panes (the page, the panels) |
| `--well`     | `#F7F7F6` | `#1E1E20` | soft areas inside a pane: cards, callouts |
| `--raised`   | `#F0F0EF` | `#252527` | hovers, secondary buttons, a question bubble |
| `--field`    | `#FFFFFF` | `#131314` | inputs |
| `--pop`      | `#1C1C1E` | `#2A2A2D` | toasts, the selection toolbar |

The greys are neutral, so the ink (`#1D3FBB`; `#9DB2FA` on dark) is the only colour. Dim is the same scheme in
navy. Text uses `--heading`, `--graphite` (body), `--pencil` (secondary) and `--reading` (the paper's text).

Scales: spacing `--s-1` to `--s-8` (4, 8, 12, 16, 20, 24, 32, 48px). Corners `--r-sm` 6, `--r-md` 10, `--r-lg` 12,
`--r-xl` 18 (ask boxes), `--r-pill`. Type `--t-xs` 12, `--t-sm` 13, `--t-md` 14 (the interface), `--t-lg` 15,
`--t-h3` 16, `--t-h2` 18, `--t-h1` 26. Controls are `--control-h` 34px (30px small), and icon buttons are 32px
(24px small).

## Type

- **Inter** for the interface: 14px, weight 500 for labels, 400 for text, 600 for titles. Page titles are 26-28px.
- **STIX Two Text** for the paper's own words: its text in the reader, quotes, abstracts, the AI's explanations.
  Paper titles in lists and cards are Inter, like the rest of the interface.
- Sentence case everywhere. No all-caps labels.
- Author lines use citation style: "Vaswani et al. (2017)".

## Components (`css/components.css`)

- **Button** (`.button`): round-ended, 34px tall. Primary is ink, `.secondary` is a soft grey fill with no border,
  `.quiet` is text until you point at it. `.small` is 30px.
- **Icon button**: one, round, 32px, the icon in graphite, a soft grey circle on hover. `.icon-button` is the
  name. Older names (`.tool-btn`, `.side-btn`, `.lib-ask-tool`, …) map to the same rule.
- **Field**: inputs, text areas and selects share one look (14px, 10px corners, a hairline). Focus shows the ink
  ring (`--ring`).
- **Card** (`.sheet`): a `--well` area with 12px corners, with no border and no shadow. Never a box inside a box.
- **Floating** (menus, popovers, the word card): `--pane` with `--shadow-pop`.
- **Ask box**: the panel's composer, the library's ask bar and the reader's box share one look: white, 18px
  corners, a soft lift. When empty it is one line, with its controls on that line.
- **Lists and tables**: rows with hairlines between them and no frame around them. The header row is small and grey.
- **Segmented control**: a grey track with the chosen option as a white chip.
- **Paper covers**: the first page of the PDF with a soft paper shadow that lifts on hover. Covers are the one
  thing that moves on hover; cards take a soft fill instead.
- **Icons**: Lucide (ISC), generated into `js/icons.js`.

## Motion

Panels slide in, and covers lift. Nothing else moves on hover. Respect `prefers-reduced-motion`.
