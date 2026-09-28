# sumyinz.com

Personal site — static HTML/CSS/JS, no build step, no framework. Deployed to
GitHub Pages (`CNAME` → `www.sumyinz.com`).

```
index.html            home (hero, experience, toolkit, rooms, contact, footer)
art/index.html        gallery wall + lightbox
playground/index.html interactive canvas/DOM exhibits
css/style.css         the design system + every shared component
css/playground.css    only what is unique to the playground page
js/theme.js           light/dark, applied before first paint
js/main.js            data loading, timeline, gantt, gallery, modals
js/dither.js          Bayer-dithered field for the playground tile
css/fonts.css         self-hosted Space Grotesk + JetBrains Mono
data/*.json           experience and project content
tools/                dev-only helpers (see below; never shipped)
```

## The colour system

Two themes, one token set. `css/style.css` declares everything twice — once in
`:root` (the dark palette, which is the base) and once in
`:root[data-theme="light"]` — and the two blocks have the same shape in the same
order, so they can be diffed line for line.

The palette is borrowed from [luganolivinglab.ch](https://www.luganolivinglab.ch/):

| role | value | used for |
| --- | --- | --- |
| violet | `#6633ff` | every action: buttons, links, active states |
| volt yellow | `#e1ff00` | highlights: hover fills, stamps, the "today" marker |
| surfaces (dark) | `#000000` / `#0a0a0a` | page and raised |
| surfaces (light) | `#f5f5f4` / `#ffffff` | page and raised |

There are two layers of names, and components only ever touch the second:

- **`--neo-theme-*`** — the theme layer. Re-declared per theme. Numbers and
  colour words only, e.g. `--neo-theme-primary`, `--neo-theme-gray-600`.
- **`--neo-*`** — the public layer. Declared once in the aliases block, and
  every component rule reads these, e.g. `--neo-primary`, `--neo-gray-600`.

**To change the accent site-wide, edit the two `--neo-theme-primary` lines.**
Nothing else needs to move. To tune one theme only, edit that theme's block.

### House rules

1. No raw colour, size, spacing or timing value below the "Base & typography"
   section. If a value is needed twice it becomes a token.
2. Never read a `--neo-theme-*` name from a component rule — go through the
   public alias.
3. `bootstrap.min.css` loads *before* `style.css` and wins any specificity tie.
   The universal reset (`*`) has zero specificity, so it loses to Bootstrap's
   element rules — `ol, ul { padding-left: 2rem }` is the one that bites. The
   explicit `ul, ol` reset block in section 2 exists for exactly that reason.

## The footer

The footer is duplicated verbatim on all three pages. `art/index.html` is the
source of truth:

```sh
node tools/sync-footer.js          # report drift between pages
node tools/sync-footer.js --write  # copy art's footer into the other two
```

It is one black plate with two bands, after the Lugano reference: a directory
(brand + three link columns) on top, then the social row with an oversized
wordmark that bleeds off the right and bottom edges. The plate stays black in
both themes on purpose — the page ends on the brand colour, not on the theme's
background. All its internal sizing derives from three local tokens at the top
of the footer block (`--neo-footer-pad`, `--neo-footer-gap`,
`--neo-footer-bleed-ink`), so rescaling the footer is a one-line change.

## Dev tools

No dependencies; these drive the Chrome/Edge already on the machine over the
DevTools protocol. Serve the folder first (`python -m http.server 8899`).

```sh
node tools/shoot.js <url> <out.png> [w] [h] [--theme=light|dark] [--full]
                    [--eval=js] [--hover=x,y] [--click=x,y] [--settle=ms]
node tools/pixel.js <shot.png> <x,y> [...]   # exact colour of a pixel
node tools/why.js   <url> "<selector>" [--theme=dark] [property]
                                             # which CSS rule actually wins
```

Two gotchas these tools exist to work around:

- **`--theme` must be passed to `shoot.js`, not applied from `--eval`.**
  `js/theme.js` re-applies the stored preference on load and will overwrite an
  attribute set after the fact, so a late eval silently screenshots the wrong
  theme. `--theme` seeds `localStorage` before the page scripts run.
- **Scroll before screenshotting, not during.** `scroll-behavior: smooth` makes
  a scripted scroll animate for several hundred milliseconds; `shoot.js`
  disables it once the page has settled so an `--eval` scroll lands instantly.

`tools/add_art_projects.py` and `scripts/generate-thumbs.sh` are content
helpers, not screenshot tooling.
