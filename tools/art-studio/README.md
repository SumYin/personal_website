# Art Studio

A drag-and-drop editor for the gallery. Drop images in, name them, fill the
fields the site actually reads, press Publish — and the image, its thumbnail and
its entry in `data/projects.json` all land together.

Dev only. Nothing here is published: the folder is served from `/__studio/` by a
local process and is not part of the site build.

```sh
node tools/art-studio/server.js          # start it; opens http://127.0.0.1:8787/__studio/
node tools/art-studio/server.js --no-open
node tools/art-studio/server.js --port 9000
```

## What Publish does

For every image in the queue, in one pass:

1. Writes the original to `images/<name>.<ext>` (the bytes you dropped, untouched).
2. Runs `scripts/generate-thumbs.sh`, which builds `images/thumbs/<name>.webp` —
   1600px wide, quality 82, never upscaled. That is the file the gallery grid and
   the footer carousel actually download. The lightbox shows this preview while
   the full-size original loads and decodes, then swaps it in with a loading
   indicator shown until it is ready.
3. Appends the entry to `data/projects.json`, with the field order already used
   in that file: `id`, `title`, `category`, `image`, `alt`, `behance`.
4. Stamps `sitemap.xml`'s `/art/` `lastmod` with today's date (toggleable).

Every write to `data/projects.json` is preceded by a backup of the previous file
in `_studio/backups/` (the last 25 are kept, and the folder is ignored by git via
the existing `_*/` rule). The Health tab can restore any of them.

## The three tabs

**Add** — drag images anywhere onto the drop zone, or click to choose. Each file
gets a card with a live preview and pre-filled fields:

- *Title* from the file name (`conscious0.png` → `Conscious`, `jupiter (2).png`
  → `Jupiter`), and the *id* / *file name* follow the title until you edit them
  yourself.
- *id* follows the convention already in `data/projects.json`: slug + index, so a
  new Scope becomes `scope-3` after `scope-0..2`. Ids are re-checked against the
  gallery and against the rest of the batch.
- *Category* is free text with suggestions (`cgi`, `space`, `genga`, `drawings`
  plus everything already in the file) and is remembered for next time.
- *Behance link* is optional. Anything that is not a `behance.net` URL is still
  accepted — the card just warns, because the site opens it in a new tab.

**Same project (variants)** shares one title, category and Behance link across the
whole batch while still giving every file its own id, file name and alt text.

Publish reports per card: *published*, *failed*, *file exists* (offers to
overwrite or rename) or *no thumbnail* (offers to publish anyway — the gallery
falls back to the original through `onerror`). Nothing is written for a card that
fails, so a bad file cannot leave a half-finished entry behind.

**Library** — every entry in `data/projects.json`, with inline editing of title,
category, alt and Behance, plus reorder, per-row thumbnail rebuild, renaming the
file on disk, and delete (entry only, or entry + files). `Ctrl/Cmd+S` saves.

The rename field moves `images/<old>` to `images/<new>`, deletes the old
thumbnail, builds the new one and updates the entry — all four, or none.

**Health** — what the store says versus what is on disk: entries whose image is
missing, thumbnails that are missing or older than their original, images on disk
that nothing references ("orphans" — adopt them and they get an entry and a
thumbnail), thumbnails with no original, the backup list, and the thumbnail
engine in use.

## Thumbnails

The generator is `scripts/generate-thumbs.sh` — the studio deliberately does not
carry its own. Before any thumbnail work it runs that script, which walks
`images/` and rebuilds whatever is missing or older than its original, so one
fresh upload is simply one more stale file for it to pick up. "Build missing" and
"Rebuild all" in the Health tab are the same pass, with `--force`.

The script needs macOS `sips` and `cwebp`. Where those are not on `PATH` (a
Windows checkout, or a Mac without Homebrew) the studio says so in Health and
converts one file at a time instead, under the same rule — 1600px wide, WebP
quality 82, never upscaled, same output name — using the first of these it finds:

| fallback | notes |
| --- | --- |
| `magick` | ImageMagick 7, shrinks only |
| `ffmpeg` | any build with libwebp, shrinks only |
| `cwebp` | resizes to 1600 even when the source is smaller |

With neither the script nor an encoder, the studio still runs, but Publish will
refuse to add an entry whose thumbnail it cannot build.

From a terminal:

```sh
bash scripts/generate-thumbs.sh                    # the canonical folder-wide pass

node tools/art-studio/server.js --thumbs           # only missing/stale, then exit
node tools/art-studio/server.js --thumbs --force   # rebuild everything, then exit
```

## Safety

- **Bind is loopback only**, and every request must arrive with a loopback `Host`
  header: a random page in your browser cannot reach in and rewrite the gallery.
- **Writes need a header.** Anything that changes a file requires
  `X-Art-Studio: 1`, which a cross-site form post cannot set.
- **File names are validated** to `[a-zA-Z0-9._ -]`, one path segment, image
  extension only, and resolved inside the repo — no traversal.
- **`POST /api/projects` replaces the file**, so it refuses a list that disagrees
  with the entry count the page loaded (`expected`) instead of silently truncating
  the gallery. The Library always sends what it loaded.
- Backups are written before every change, and both the write and the restore are
  atomic (temp file + rename).

## API

Raw bytes for uploads, with the fields in a base64 `X-Art-Meta` header — no
multipart parser, and large PNGs are streamed straight to disk.

```sh
curl -X POST http://127.0.0.1:8787/__studio/api/upload \
     -H 'X-Art-Studio: 1' \
     -H "X-Art-Meta: $(printf '{"filename":"new.png","title":"New","category":"cgi"}' | base64)" \
     --data-binary @new.png
```

| route | body | does |
| --- | --- | --- |
| `GET  /api/state` | — | gallery, health report, engine, backups |
| `GET  /api/jobs/<id>` | — | progress of a thumbnail batch |
| `POST /api/upload` | raw image + `X-Art-Meta` | image + thumbnail + entry |
| `POST /api/projects` | `{projects, expected}` | replace the gallery (Library save) |
| `POST /api/rename` | `{id, filename, overwrite}` | move the file and its thumbnail |
| `POST /api/delete` | `{ids, files}` | drop entries, optionally with files |
| `POST /api/thumbnails` | `{ids \| images \| force}` | build thumbnails, returns a job |
| `POST /api/adopt` | `{files, category}` | add entries for images already on disk |
| `POST /api/restore` | `{name}` | put a backup back |
| `POST /api/sitemap` | — | stamp `/art/` `lastmod` |
| `POST /api/reveal` | — | open the `images/` folder in the file manager |

`POST /api/upload` answers `409 EXISTS` when the file name is taken and
`422 THUMB_FAILED` when the thumbnail engine could not read the image — in both
cases the upload is rolled back. `THUMB_FAILED` can be retried with
`"allowMissingThumb": true`.

## Files

```
server.js    HTTP server: static site (read-only) + the write API + jobs
thumbs.js    runs scripts/generate-thumbs.sh, and the single-file fallbacks
studio.html  the UI shell
studio.css   studio-only layout; reads the site's --neo-* tokens
studio.js    queue, library, health; talks to the API only
```

`tools/add_art_projects.py` still works for adding entries from a terminal, but it
writes no thumbnails and never moves a file. This folder supersedes it;
`scripts/generate-thumbs.sh` remains the thumbnail generator.
