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
js/hero.js            the home hero: three halftone screens printed on the page,
                      placed and erased the way Opal Camera's footer did it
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
| raised surface | `#0a0a0a` dark / `#ffffff` light | cards, navbar, panels |
| interactive grey | `#292929` dark / `#e6e6e5` light | skill tags, secondary buttons |
| page | `#000000` dark / `#f5f5f4` light | the background |

The raised surface deliberately stays close to the page. The interactive grey is
the reference's brand-block grey (white at 16% over black), and it is **only**
spent on small pressable blocks — a skill tag, a secondary button. Lifting every
raised surface to it was tried and read as too heavy; keep it scarce.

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

## The hero

The home hero is draft 05 of the `_hero` options ("register"): three halftone
screens — C 15°, M 30°, Y 45° — each dot sized from our own warped fractal
noise. `js/hero.js` draws it, section 6 of `css/style.css` is the sheet, the
crop mark and the copy, and `index.html` has the markup.

The screen and the pointer are both rebuilt from Opal Camera's footer, which
the Wayback Machine still has:

<https://web.archive.org/web/20230823143735/https://opalcamera.com/>

A dot sits on every corner of every cell of a rotated square lattice, and its
radius is the density under it raised to 1.125 and multiplied by 0.9 of a cell —
their curve and their ceiling, not the square root a true halftone takes, so a
cell with ink on it goes solid and the screen is read at its edge. The density
under a dot is the field sampled three times: at the dot, and at either end of a
diameter 0.66 of a cell long. One field feeds all three screens, as their one
texture did, which leaves the colour to where the lattices overlap. The pointer
writes to a 64x64 trail buffer that decays 0.997 a frame and is spent as its
eighth power, so the plate opens a hole along the cursor and closes it behind it
over about two seconds. `js/hero.js` carries the derivation, the three places we
deliberately differ, and `TRAIL_SPEED`, which widens their cursor ramp.

The ruling is 18px at Opal's 1648px design width and follows the sheet from
there; the spec line under the buttons reads back the ruling and the dot count.

The field re-prints itself every five seconds. The noise is seeded into the
thousands and the fbm multiplies its coordinates up from there, so a step of a
hundredth of a phase is a whole new field rather than a nudge — the ink is
eased across over about two seconds rather than cut.

It is the only thing on the site that prints in **process** colour rather than
the brand palette — a separation that resolves needs actual cyan, magenta and
yellow — so the three inks are their own token, `--neo-hero-inks`, declared in
both theme blocks:

- **light** — pure cyan, magenta and yellow on the page's own paper; the
  screens `multiply` where they pile up. There is no black plate: black is
  where all three land on the same pixel, which is why the fringes stay
  coloured.
- **dark** — the same three screens read additively instead, pure red, green
  and blue re-inked to read as light on black, and `screen` where they pile up
  instead of `multiply`.

`js/hero.js` reads the hero's own background to decide which of the two it is
printing, so re-inking the hero (or moving it onto another surface) is a token
edit and never a script edit.

The copy column is centred, and the zone it keeps clear is **measured**, not
hard-coded: `js/hero.js` reads the copy's own box and thins the ink inside it
(plus a pad that scales with the sheet), so moving the text never means
re-tuning the field. The two buttons are magnetic — the `[data-magnetic]`
wrapper leans toward the pointer, which leaves `.neo-btn`'s own hover
transform alone.

The section's footprint is deliberate: `--neo-hero-stand` is one viewport plus
the pad the old two-column hero's stretching row left behind, so the fold and
every section below it stayed exactly where they were when the hero changed.

## The footer

The footer is duplicated verbatim on all three pages. `art/index.html` is the
source of truth:

```sh
node tools/sync-footer.js          # report drift between pages
node tools/sync-footer.js --write  # copy art's footer into the other two
```

It is one black plate in three parts, after the Lugano reference:

1. **The directory** — brand and tagline on the left, two link columns
   right-aligned so they hug the right edge.
2. **The contact row** — every way to reach the site, exactly once. Nothing
   below it repeats a contact method.
3. **The two plates** — a 50/50 split, unequal in height and sharing a bottom
   edge. The tall one is the black art/gallery plate, sized 1.25x the reference
   height so it reaches further up into the black band; the short one is the
   volt-yellow contact plate (1/2.6 of the reference), which drops to grey on
   hover.

The whole footer is **full-bleed**: the bands carry the horizontal padding and
`.neo-footer` itself carries none, which is what makes the plates meet the left,
right and bottom edges of the page instead of floating inside an inset. Do not
put horizontal padding back on `.neo-footer`.

Both plate fills are pinned literals rather than theme tokens: the footer does
not invert between themes, so `--neo-white` there would turn the grey plate
white in the light theme. Sizing derives from `--neo-footer-pad`,
`--neo-footer-gap` and `--neo-footer-tall`; `--neo-footer-short` and
`--neo-footer-gallery` are *derived* from `--neo-footer-tall`, so the 2.6 : 1
ratio and the gallery's 1.25x stretch can never drift independently.
`node tools/audit-theme-scope.js "13. FOOTER" "14. UTILITIES"` asserts that the
footer still reads zero theme-dependent tokens.

Below 768px the plates stay side by side — the split is the point — and the
directory and contact row both go to a single column.

## Editing these files

Two things bite in this repo, both worth knowing before you reach for a shell:

- **Never round-trip a source file through PowerShell's `Get-Content` /
  `Set-Content`.** Windows PowerShell 5.1 decodes as CP1252, so every em-dash and
  en-dash in a comment comes back double-encoded and a BOM gets prepended. Use
  the editor tools, or Node, which handles UTF-8 correctly.
- **`bootstrap.min.css` loads before `style.css` and wins any specificity tie.**
  The universal reset (`*`) has zero specificity, so it loses to Bootstrap's
  element rules — `ol, ul { padding-left: 2rem }` is the one that bites. These
  failures are silent: the rule looks right in a diff and simply does nothing.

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

## Art studio

Adding artwork by hand means editing `data/projects.json`, dropping a file into
`images/` and building `images/thumbs/<name>.webp` to match, getting the field
order right and remembering the sitemap. `tools/art-studio/` does all of it from
one drag-and-drop page:

```sh
node tools/art-studio/server.js      # http://127.0.0.1:8787/__studio/
```

Drop images in, give them titles, publish. The originals land in `images/`, the
1600px WebP thumbnails land in `images/thumbs/`, the entries are appended to
`data/projects.json` in the same field order as the file already uses, and
`sitemap.xml`'s `/art/` `lastmod` is stamped. It also edits and deletes existing
entries, renames files on disk, and reports the things that quietly rot: entries
whose image is gone, thumbnails that are missing or older than their original,
and images sitting in `images/` that nothing references.

In the gallery lightbox, the thumbnail appears first while the full-size
original loads and decodes; the original replaces it when ready, with a small
loading indicator in the meantime.

It writes nothing outside `images/`, `images/thumbs/`, `data/projects.json` and
`sitemap.xml`, backs up `data/projects.json` into the ignored `_studio/backups/`
before every change, and only answers to loopback. Thumbnails are still
`scripts/generate-thumbs.sh`'s job — the studio runs that script, and only falls
back to a single-file encoder where the script cannot run. See
[`tools/art-studio/README.md`](tools/art-studio/README.md) for the details and the
API. It does more than `tools/add_art_projects.py`.
