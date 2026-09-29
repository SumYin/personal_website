/**
 * tools/art-studio/server.js — the art studio (dev only, never shipped)
 * ---------------------------------------------------------------------------
 * A drag-and-drop front end for the gallery. It is one process with three jobs:
 *
 *   1. Serve the real site from the repo root, read-only, so the studio can link
 *      straight into /art/ and show the gallery with the data it just wrote.
 *   2. Serve the studio UI itself under /__studio/.
 *   3. Own the writes: drop an image in, and it lands in images/, its WebP
 *      thumbnail lands in images/thumbs/, and data/projects.json gains the entry
 *      — validated, backed up, written atomically.
 *
 * Zero dependencies. Node only. Uploads are the raw file bytes with the fields
 * in an X-Art-Meta header (base64 JSON), which avoids a multipart parser and
 * keeps large PNGs off the heap.
 *
 *   node tools/art-studio/server.js
 *   node tools/art-studio/server.js --port 8787 --no-open
 *   node tools/art-studio/server.js --thumbs --force     # CLI, no server
 *
 * Bind stays on the loopback interface. State-changing requests must carry the
 * X-Art-Studio header and a loopback Host, so a random page in the browser
 * cannot reach in and rewrite the gallery.
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const thumbs = require('./thumbs');

const ROOT = thumbs.ROOT;
const STUDIO_DIR = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const PROJECTS_PATH = path.join(DATA_DIR, 'projects.json');
const IMAGES_DIR = thumbs.IMAGES_DIR;
const THUMBS_DIR = thumbs.THUMBS_DIR;
const BACKUP_DIR = path.join(ROOT, '_studio', 'backups');
const SITEMAP_PATH = path.join(ROOT, 'sitemap.xml');
const ART_PAGE_PATH = path.join(ROOT, 'art', 'index.html');

const SOURCE_EXT = new Set(['.png', '.jpg', '.jpeg', '.jfif', '.webp', '.bmp', '.tif', '.tiff', '.gif', '.avif']);
const FIELD_ORDER = ['id', 'title', 'category', 'image', 'alt', 'behance'];
const MAX_UPLOAD_BYTES = 300 * 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_BACKUPS = 25;

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
};

/* ==========================================================================
   Small shared helpers
   ========================================================================== */

const log = (...args) => console.log(...args);

function slugify(value) {
    return String(value || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'project';
}

/** "conscious0.png" → "Conscious"; "jupiter (1).png" → "Jupiter". */
function titleFromFilename(filename) {
    let stem = path.basename(String(filename || ''), path.extname(String(filename || '')));
    stem = stem.replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
    stem = stem.replace(/\s*\(\d+\)\s*$/, '');      // trailing (2)
    stem = stem.replace(/\s+\d+$/, '');             // trailing " 2"
    stem = stem.replace(/(?<=[a-z]{2})\d{1,2}$/i, ''); // glued index: conscious0
    stem = stem.replace(/\s+/g, ' ').trim();
    if (!stem) stem = 'Untitled';
    return stem
        .split(' ')
        .map((word) => (word.length > 1 ? word[0].toUpperCase() + word.slice(1) : word.toUpperCase()))
        .join(' ');
}

/** Matches the convention already in data/projects.json: conscious-0, scope-1. */
function nextId(title, existingIds, slugOverride) {
    const slug = slugOverride ? slugify(slugOverride) : slugify(title);
    let max = -1;
    const pattern = new RegExp(`^${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`);
    for (const id of existingIds) {
        const match = pattern.exec(String(id));
        if (match) max = Math.max(max, Number(match[1]));
    }
    let candidate = `${slug}-${max + 1}`;
    let bump = max + 1;
    while (existingIds.has(candidate)) {
        bump += 1;
        candidate = `${slug}-${bump}`;
    }
    return candidate;
}

function imageRel(filename) {
    return `images/${filename}`;
}

function absImage(rel) {
    return thumbs.absFromRel(rel);
}

function normaliseRel(rel) {
    return String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function safeJoinAbs(rel) {
    const resolved = path.resolve(ROOT, normaliseRel(rel));
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
        throw Object.assign(new Error(`path escapes the repo: ${rel}`), { status: 400 });
    }
    return resolved;
}

/* ==========================================================================
   data/projects.json
   ========================================================================== */

function readProjects() {
    const raw = fs.readFileSync(PROJECTS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const projects = Array.isArray(parsed.projects) ? parsed.projects : [];
    return projects.map(orderFields);
}

function orderFields(project) {
    const ordered = {};
    for (const key of FIELD_ORDER) {
        const value = project[key];
        if (value === undefined || value === null || value === '') continue;
        ordered[key] = String(value);
    }
    // Anything unexpected (a future field) survives instead of being dropped.
    for (const [key, value] of Object.entries(project)) {
        if (!(key in ordered)) ordered[key] = value;
    }
    return ordered;
}

function serialise(projects) {
    return `${JSON.stringify({ projects: projects.map(orderFields) }, null, 2)}\n`;
}

function backupProjects(reason) {
    try {
        if (!fs.existsSync(PROJECTS_PATH)) return null;
        fs.mkdirSync(BACKUP_DIR, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const name = `${stamp}${reason ? `-${slugify(reason)}` : ''}.json`;
        fs.copyFileSync(PROJECTS_PATH, path.join(BACKUP_DIR, name));

        const kept = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).sort();
        for (const stale of kept.slice(0, Math.max(0, kept.length - MAX_BACKUPS))) {
            fs.rmSync(path.join(BACKUP_DIR, stale), { force: true });
        }
        return name;
    } catch (error) {
        log(`  ! backup failed: ${error.message}`);
        return null;
    }
}

/** Atomic: temp file in the same folder, then rename over the target. */
function writeProjects(projects, reason) {
    const prepared = projects.map(orderFields);
    const backup = backupProjects(reason);
    const temp = `${PROJECTS_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(temp, serialise(prepared), 'utf8');
    fs.renameSync(temp, PROJECTS_PATH);
    return { backup, projects: prepared };
}

function listBackups() {
    try {
        return fs.readdirSync(BACKUP_DIR)
            .filter((f) => f.endsWith('.json'))
            .map((name) => {
                const abs = path.join(BACKUP_DIR, name);
                const stat = fs.statSync(abs);
                let count = null;
                try {
                    count = JSON.parse(fs.readFileSync(abs, 'utf8')).projects.length;
                } catch { /* unreadable backup, still listable */ }
                return { name, bytes: stat.size, modified: stat.mtime.toISOString(), count };
            })
            .sort((a, b) => b.name.localeCompare(a.name));
    } catch {
        return [];
    }
}

/* ==========================================================================
   Validation
   ========================================================================== */

function validateFilename(value) {
    const name = path.basename(String(value || '').trim());
    if (!name || name === '.' || name === '..') {
        throw Object.assign(new Error('A file name is required.'), { status: 400 });
    }
    if (name !== String(value).trim() || /[\\/]/.test(String(value))) {
        throw Object.assign(new Error('File names cannot contain folders.'), { status: 400 });
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._ -]*$/.test(name)) {
        throw Object.assign(new Error('Use letters, numbers, dashes, underscores and dots only.'), { status: 400 });
    }
    const ext = path.extname(name).toLowerCase();
    if (!SOURCE_EXT.has(ext)) {
        throw Object.assign(new Error(`Unsupported image type "${ext || 'none'}".`), { status: 400 });
    }
    const stem = path.basename(name, path.extname(name));
    if (!stem) throw Object.assign(new Error('That file name has no name before the extension.'), { status: 400 });
    return `${stem}${ext}`;
}

function validateEntry(input, options = {}) {
    const title = String(input.title || '').trim();
    if (!title) throw Object.assign(new Error('A title is required.'), { status: 400 });

    const category = slugify(input.category || 'cgi');
    const image = normaliseRel(input.image);
    if (!image) throw Object.assign(new Error('An image path is required.'), { status: 400 });

    let id = String(input.id || '').trim();
    if (id && !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
        throw Object.assign(new Error(`"${id}" is not a valid id — lowercase letters, numbers and dashes only.`), { status: 400 });
    }
    if (!id) id = slugify(title);

    let behance = String(input.behance || '').trim();
    if (behance) {
        if (!/^https?:\/\//i.test(behance)) behance = `https://${behance}`;
        let host;
        try {
            host = new URL(behance).hostname;
        } catch {
            throw Object.assign(new Error(`"${input.behance}" is not a usable link.`), { status: 400 });
        }
        // Not fatal: js/main.js just opens the URL in a new tab. Worth saying,
        // though, because the label on the card says "View on Behance".
        if (!/(^|\.)behance\.net$/i.test(host) && Array.isArray(options.warnings)) {
            options.warnings.push(`${behance} is not a behance.net link — it will still open in a new tab.`);
        }
    }

    return { id, title, category, image, alt: String(input.alt || title).trim() || title, behance: behance || undefined };
}

function ensureUniqueId(entry, projects, previousId) {
    const taken = new Set(projects.filter((p) => p.id !== previousId).map((p) => p.id));
    if (!taken.has(entry.id)) return entry.id;
    return nextId(entry.title, taken);
}

/* ==========================================================================
   Health report — what the store says vs what is on disk
   ========================================================================== */

function listSourceFiles() {
    if (!fs.existsSync(IMAGES_DIR)) return [];
    return fs.readdirSync(IMAGES_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        // Dotfiles are uploads still in flight; never treat them as content.
        .filter((name) => !name.startsWith('.'))
        .filter((name) => SOURCE_EXT.has(path.extname(name).toLowerCase()))
        .sort((a, b) => a.localeCompare(b));
}

function statSafe(abs) {
    try {
        return fs.statSync(abs);
    } catch {
        return null;
    }
}

function computeHealth(projects) {
    const files = listSourceFiles();
    const referenced = new Map();

    for (const project of projects) {
        const rel = normaliseRel(project.image);
        referenced.set(rel.toLowerCase(), (referenced.get(rel.toLowerCase()) || 0) + 1);
    }

    const entries = projects.map((project) => {
        const rel = normaliseRel(project.image);
        const abs = absImage(rel);
        const source = statSafe(abs);
        const thumbRel = thumbs.thumbRelFor(rel);
        const thumbAbs = absImage(thumbRel);
        const thumbStat = statSafe(thumbAbs);
        return {
            id: project.id,
            image: rel,
            title: project.title,
            category: project.category,
            exists: Boolean(source),
            bytes: source ? source.size : 0,
            thumbRel,
            thumbExists: Boolean(thumbStat),
            thumbBytes: thumbStat ? thumbStat.size : 0,
            thumbStale: Boolean(source && thumbStat && thumbStat.mtimeMs < source.mtimeMs),
        };
    });

    const orphans = files
        .filter((name) => !referenced.has(imageRel(name).toLowerCase()))
        .map((name) => {
            const abs = path.join(IMAGES_DIR, name);
            const thumbAbs = path.join(THUMBS_DIR, `${path.basename(name, path.extname(name))}.webp`);
            const stat = statSafe(abs);
            const thumbStat = statSafe(thumbAbs);
            return {
                file: name,
                image: imageRel(name),
                bytes: stat ? stat.size : 0,
                modified: stat ? stat.mtime.toISOString() : null,
                thumbExists: Boolean(thumbStat),
                thumbStale: Boolean(stat && thumbStat && thumbStat.mtimeMs < stat.mtimeMs),
            };
        });

    const unreferencedThumbs = (fs.existsSync(THUMBS_DIR) ? fs.readdirSync(THUMBS_DIR) : [])
        .filter((name) => name.toLowerCase().endsWith('.webp'))
        .filter((name) => {
            const abs = path.join(THUMBS_DIR, name);
            if (!statSafe(abs)) return false;
            const stem = path.basename(name, '.webp').toLowerCase();
            return !files.some((file) => path.basename(file, path.extname(file)).toLowerCase() === stem);
        });

    const missing = entries.filter((entry) => !entry.exists);
    const thumbsMissing = entries.filter((entry) => entry.exists && !entry.thumbExists);
    const thumbsStale = entries.filter((entry) => entry.exists && entry.thumbExists && entry.thumbStale);

    return {
        entries,
        orphans,
        unreferencedThumbs,
        missing,
        thumbsMissing,
        thumbsStale,
        totals: {
            projects: projects.length,
            images: files.length,
            thumbs: entries.filter((entry) => entry.thumbExists).length + orphans.filter((o) => o.thumbExists).length,
            sourceBytes: files.reduce((sum, name) => sum + (statSafe(path.join(IMAGES_DIR, name))?.size || 0), 0),
            thumbBytes: (fs.existsSync(THUMBS_DIR) ? fs.readdirSync(THUMBS_DIR) : [])
                .reduce((sum, name) => sum + (statSafe(path.join(THUMBS_DIR, name))?.size || 0), 0),
        },
    };
}

/* ==========================================================================
   sitemap.xml — the art page's lastmod is site information too
   ========================================================================== */

function touchArtLastmod() {
    try {
        const xml = fs.readFileSync(SITEMAP_PATH, 'utf8');
        const today = new Date().toISOString().slice(0, 10);
        const block = /(<url>\s*<loc>[^<]*\/art\/<\/loc>\s*<lastmod>)([^<]*)(<\/lastmod>)/;
        if (!block.test(xml)) return { updated: false, lastmod: null };
        const next = xml.replace(block, `$1${today}$3`);
        if (next === xml) return { updated: false, lastmod: today };
        fs.writeFileSync(SITEMAP_PATH, next, 'utf8');
        return { updated: true, lastmod: today };
    } catch (error) {
        return { updated: false, error: error.message };
    }
}

/* ==========================================================================
   Background jobs (thumbnail batches)
   ========================================================================== */

const jobs = new Map();
let jobSeq = 0;

function startJob(label, work) {
    jobSeq += 1;
    const id = `job-${jobSeq}`;
    const job = { id, label, state: 'running', started: Date.now(), finished: null, report: null, error: null, progress: null };
    jobs.set(id, job);

    work((progress) => { job.progress = progress; })
        .then((report) => {
            job.state = 'done';
            job.report = report;
        })
        .catch((error) => {
            job.state = 'failed';
            job.error = error.message;
        })
        .finally(() => {
            job.finished = Date.now();
            // Keep the registry tiny; the UI polls the job it just started.
            if (jobs.size > 20) {
                const oldest = [...jobs.values()].sort((a, b) => a.started - b.started)[0];
                if (oldest && oldest.state !== 'running') jobs.delete(oldest.id);
            }
        });

    return job;
}

/* ==========================================================================
   HTTP plumbing
   ========================================================================== */

function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function sendError(res, error) {
    const status = error && error.status ? error.status : 500;
    if (status >= 500) log(`  ! ${error && error.stack ? error.stack : error}`);
    sendJson(res, status, { ok: false, error: (error && error.message) || 'Something went wrong.' });
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_JSON_BYTES) {
                reject(Object.assign(new Error('Request body too large.'), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (!chunks.length) return resolve({});
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch {
                reject(Object.assign(new Error('Request body was not valid JSON.'), { status: 400 }));
            }
        });
        req.on('error', reject);
    });
}

/** Streams the raw upload straight to a scratch file — never into memory. */
function streamToFile(req, destination) {
    return new Promise((resolve, reject) => {
        const out = fs.createWriteStream(destination);
        let size = 0;
        let settled = false;

        const fail = (error) => {
            if (settled) return;
            settled = true;
            out.destroy();
            reject(error);
        };

        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_UPLOAD_BYTES) {
                fail(Object.assign(new Error('That file is larger than the 300MB upload limit.'), { status: 413 }));
                req.destroy();
            }
        });
        req.pipe(out);
        out.on('finish', () => {
            if (settled) return;
            settled = true;
            resolve(size);
        });
        out.on('error', fail);
        req.on('error', fail);
    });
}

function decodeMeta(req) {
    const header = req.headers['x-art-meta'];
    if (!header) return {};
    try {
        return JSON.parse(Buffer.from(String(header), 'base64').toString('utf8'));
    } catch {
        throw Object.assign(new Error('The X-Art-Meta header was not valid base64 JSON.'), { status: 400 });
    }
}

function isLoopbackHost(host) {
    if (!host) return false;
    const name = String(host).split(':')[0].replace(/^\[|\]$/g, '').toLowerCase();
    return name === '127.0.0.1' || name === 'localhost' || name === '::1' || name === '0.0.0.0';
}

/* ==========================================================================
   Static files (the live site, read-only)
   ========================================================================== */

const DENIED_SEGMENTS = new Set(['.git', '.claude', '.vscode', '.idea', 'node_modules', '_studio']);
const NO_STORE = new Set(['.json', '.html']);

function resolveStaticPath(pathname) {
    const decoded = decodeURIComponent(pathname.split('?')[0]);
    const relative = decoded.replace(/^\/+/, '');
    const segments = relative.split('/').filter(Boolean);

    for (const segment of segments) {
        if (DENIED_SEGMENTS.has(segment) || (segment.startsWith('.') && segment !== '.well-known') || segment.startsWith('_')) {
            return null;
        }
    }

    let abs = path.resolve(ROOT, relative);
    if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;

    const stat = statSafe(abs);
    if (stat && stat.isDirectory()) abs = path.join(abs, 'index.html');
    return abs;
}

function serveFile(req, res, abs, cacheControl) {
    const stat = statSafe(abs);
    if (!stat || !stat.isFile()) return false;

    const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat.size,
        'Cache-Control': cacheControl,
    });
    if (req.method === 'HEAD') {
        res.end();
        return true;
    }
    fs.createReadStream(abs).pipe(res);
    return true;
}

/* ==========================================================================
   API routes
   ========================================================================== */

function statePayload() {
    const projects = readProjects();
    const health = computeHealth(projects);
    const thumbnailer = thumbs.describe();
    const categories = [...new Set(projects.map((p) => p.category).filter(Boolean))].sort();

    return {
        ok: true,
        root: ROOT,
        projects,
        categories,
        defaults: { width: thumbs.DEFAULT_WIDTH, quality: thumbs.DEFAULT_QUALITY },
        backend: thumbnailer.primary,
        script: thumbnailer.script,
        engine: thumbnailer.engine,
        backups: listBackups(),
        health,
        imagesDir: path.relative(ROOT, IMAGES_DIR).split(path.sep).join('/'),
        thumbsDir: path.relative(ROOT, THUMBS_DIR).split(path.sep).join('/'),
    };
}

async function apiUpload(req, res) {
    const meta = decodeMeta(req);
    const filename = validateFilename(meta.filename);
    const target = path.join(IMAGES_DIR, filename);
    const overwrite = Boolean(meta.overwrite);

    if (fs.existsSync(target) && !overwrite) {
        throw Object.assign(new Error(`images/${filename} already exists.`), { status: 409, code: 'EXISTS' });
    }

    fs.mkdirSync(IMAGES_DIR, { recursive: true });
    const tempUpload = path.join(IMAGES_DIR, `.upload-${process.pid}-${Date.now()}${path.extname(filename)}`);

    let bytes;
    try {
        bytes = await streamToFile(req, tempUpload);
    } catch (error) {
        fs.rmSync(tempUpload, { force: true });
        throw error;
    }

    if (!bytes) {
        fs.rmSync(tempUpload, { force: true });
        throw Object.assign(new Error('The upload was empty.'), { status: 400 });
    }

    fs.renameSync(tempUpload, target);
    const rel = imageRel(filename);

    const thumb = await thumbs.generate(target, path.join(THUMBS_DIR, `${path.basename(filename, path.extname(filename))}.webp`), { force: true });

    if (!thumb.ok && !meta.allowMissingThumb) {
        fs.rmSync(target, { force: true });
        throw Object.assign(new Error(`Could not build a thumbnail, so nothing was published: ${thumb.error}`), {
            status: 422,
            code: 'THUMB_FAILED',
            thumbError: thumb.error,
        });
    }

    const projects = readProjects();
    const warnings = [];
    const entry = validateEntry({ ...meta, image: rel }, { warnings });
    // The id the page asked for, unless it has since been taken.
    entry.id = ensureUniqueId(entry, projects);

    projects.push(entry);
    const { backup } = writeProjects(projects, `add ${entry.id}`);

    let sitemap = { updated: false };
    if (meta.touchSitemap !== false) sitemap = touchArtLastmod();

    log(`  + ${entry.id}  ← ${filename} (${(bytes / 1024 / 1024).toFixed(1)}MB, thumb ${(thumb.bytes / 1024).toFixed(0)}KB${thumb.skipped ? ', reused' : ''})`);

    sendJson(res, 200, {
        ok: true,
        entry,
        bytes,
        warnings,
        thumb: { rel: thumbs.thumbRelFor(rel), bytes: thumb.bytes, backend: thumb.backend, warning: thumb.ok ? null : thumb.error },
        total: projects.length,
        backup,
        sitemap,
    });
}

async function apiProjects(req, res) {
    const body = await readJsonBody(req);
    if (!Array.isArray(body.projects)) {
        throw Object.assign(new Error('Expected { projects: [...] }.'), { status: 400 });
    }

    const existing = readProjects();

    // This endpoint replaces the file, so it must not be possible to truncate
    // the gallery with a stale or partial array. The client sends the entry
    // count it loaded; if the file has moved on since, refuse and say so.
    if (Number.isInteger(body.expected) && body.expected !== existing.length) {
        throw Object.assign(new Error(
            `The gallery now has ${existing.length} entries but this page started from ${body.expected}. ` +
            'Reload the page so nothing is lost, then make your edits again.'
        ), { status: 409, code: 'STALE' });
    }

    const warnings = [];
    const byId = new Map(existing.map((p) => [p.id, p]));
    const seenIds = new Set();
    const prepared = [];

    for (const incoming of body.projects) {
        const previous = byId.get(incoming.id);
        const entry = validateEntry({ ...previous, ...incoming }, { warnings });
        if (seenIds.has(entry.id)) {
            throw Object.assign(new Error(`Duplicate id "${entry.id}".`), { status: 400 });
        }
        seenIds.add(entry.id);
        // The file on disk is renamed through /api/rename, never silently here.
        prepared.push(entry);
    }

    const { backup } = writeProjects(prepared, 'library edit');
    sendJson(res, 200, { ok: true, projects: prepared.length, warnings, backup });
}

async function apiRename(req, res) {
    const body = await readJsonBody(req);
    const projects = readProjects();
    const project = projects.find((p) => p.id === body.id);
    if (!project) throw Object.assign(new Error(`No project with id "${body.id}".`), { status: 404 });

    const oldRel = normaliseRel(project.image);
    const oldName = path.basename(oldRel);
    const newName = validateFilename(body.filename || oldName);
    const newRel = imageRel(newName);

    if (newRel.toLowerCase() === oldRel.toLowerCase()) {
        sendJson(res, 200, { ok: true, changed: false, entry: project });
        return;
    }

    const oldAbs = absImage(oldRel);
    const newAbs = absImage(newRel);
    const newThumbAbs = absImage(thumbs.thumbRelFor(newRel));

    if (!fs.existsSync(oldAbs)) {
        throw Object.assign(new Error(`images/${oldName} is not on disk, so it cannot be renamed.`), { status: 404 });
    }

    if (fs.existsSync(newAbs) && newRel.toLowerCase() !== oldRel.toLowerCase()) {
        if (!body.overwrite) {
            throw Object.assign(new Error(`images/${newName} already exists.`), { status: 409, code: 'EXISTS' });
        }
        fs.rmSync(newAbs, { force: true });
    }

    fs.renameSync(oldAbs, newAbs);
    fs.rmSync(absImage(thumbs.thumbRelFor(oldRel)), { force: true });

    const thumb = await thumbs.generate(newAbs, newThumbAbs, { force: true });

    project.image = newRel;
    const { backup } = writeProjects(projects, `rename ${project.id}`);

    log(`  ~ ${project.id}  ${oldName} → ${newName}`);

    sendJson(res, 200, {
        ok: true,
        changed: true,
        entry: project,
        thumb: { rel: thumbs.thumbRelFor(newRel), bytes: thumb.bytes, warning: thumb.ok ? null : thumb.error },
        backup,
    });
}

async function apiDelete(req, res) {
    const body = await readJsonBody(req);
    const ids = new Set(Array.isArray(body.ids) ? body.ids.map(String) : []);
    if (!ids.size) throw Object.assign(new Error('Nothing selected.'), { status: 400 });

    const projects = readProjects();
    const keeping = [];
    const removed = [];

    for (const project of projects) {
        if (!ids.has(project.id)) {
            keeping.push(project);
            continue;
        }
        removed.push(project);
        if (body.files) {
            const rel = normaliseRel(project.image);
            fs.rmSync(absImage(rel), { force: true });
            fs.rmSync(absImage(thumbs.thumbRelFor(rel)), { force: true });
        }
    }

    if (!removed.length) throw Object.assign(new Error('None of those ids are in the gallery.'), { status: 404 });

    const { backup } = writeProjects(keeping, 'delete');
    log(`  - removed ${removed.map((p) => p.id).join(', ')}${body.files ? ' (files too)' : ''}`);

    sendJson(res, 200, { ok: true, removed: removed.length, filesDeleted: Boolean(body.files), total: keeping.length, backup });
}

async function apiThumbnails(req, res) {
    const body = await readJsonBody(req);
    const projects = readProjects();
    const health = computeHealth(projects);

    let images;
    if (Array.isArray(body.images) && body.images.length) {
        images = body.images.map(normaliseRel);
    } else if (Array.isArray(body.ids) && body.ids.length) {
        const ids = new Set(body.ids.map(String));
        images = health.entries.filter((entry) => ids.has(entry.id)).map((entry) => entry.image);
    } else if (body.force) {
        images = health.entries.filter((entry) => entry.exists).map((entry) => entry.image);
    } else {
        images = [...new Set([...health.thumbsMissing, ...health.thumbsStale].map((entry) => entry.image))];
    }

    if (!images.length) {
        sendJson(res, 200, { ok: true, job: null, message: 'Every thumbnail is already up to date.' });
        return;
    }

    const force = Boolean(body.force);
    const job = startJob(`thumbnails ×${images.length}`, (onProgress) => thumbs.generateMany(images, { force, onProgress }));

    log(`  ⟳ ${job.label}`);
    sendJson(res, 202, { ok: true, job: { id: job.id, label: job.label, total: images.length } });
}

async function apiAdopt(req, res) {
    const body = await readJsonBody(req);
    const files = (Array.isArray(body.files) ? body.files : []).map((file) => path.basename(String(file)));
    if (!files.length) throw Object.assign(new Error('No files selected.'), { status: 400 });

    const projects = readProjects();
    const ids = new Set(projects.map((p) => p.id));
    const added = [];
    const skipped = [];
    const warnings = [];

    for (const file of files) {
        const rel = imageRel(file);
        const abs = absImage(rel);
        if (!fs.existsSync(abs)) {
            skipped.push({ file, reason: 'not on disk' });
            continue;
        }
        if (projects.some((p) => normaliseRel(p.image).toLowerCase() === rel.toLowerCase())) {
            skipped.push({ file, reason: 'already in the gallery' });
            continue;
        }

        const title = body.title ? String(body.title) : titleFromFilename(file);
        const entry = validateEntry({
            title,
            category: body.category || 'cgi',
            image: rel,
            alt: title,
        }, { warnings });
        entry.id = nextId(entry.title, ids, entry.id);
        ids.add(entry.id);

        const thumb = await thumbs.generate(abs, absImage(thumbs.thumbRelFor(rel)));
        projects.push(entry);
        added.push({ ...entry, thumbBytes: thumb.bytes, thumbWarning: thumb.ok ? null : thumb.error });
    }

    if (!added.length) {
        sendJson(res, 200, { ok: true, added: [], skipped, total: projects.length });
        return;
    }

    const { backup } = writeProjects(projects, 'adopt');
    log(`  ⇢ adopted ${added.length} file(s): ${added.map((a) => a.id).join(', ')}`);
    sendJson(res, 200, { ok: true, added, skipped, warnings, total: projects.length, backup });
}

async function apiRestore(req, res) {
    const body = await readJsonBody(req);
    const name = path.basename(String(body.name || ''));
    const source = path.join(BACKUP_DIR, name);

    if (!name.endsWith('.json') || !fs.existsSync(source)) {
        throw Object.assign(new Error('That backup does not exist.'), { status: 404 });
    }

    const parsed = JSON.parse(fs.readFileSync(source, 'utf8'));
    if (!Array.isArray(parsed.projects)) {
        throw Object.assign(new Error('That backup is not a gallery file.'), { status: 400 });
    }

    backupProjects('before-restore');
    const temp = `${PROJECTS_PATH}.restore.tmp`;
    fs.copyFileSync(source, temp);
    fs.renameSync(temp, PROJECTS_PATH);

    log(`  ↩ restored ${name} (${parsed.projects.length} entries)`);
    sendJson(res, 200, { ok: true, restored: name, total: parsed.projects.length });
}

function apiReveal(req, res) {
    const target = path.join(ROOT, 'images');
    const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    try {
        spawn(command, [target], { stdio: 'ignore', detached: true, windowsHide: true }).unref();
        sendJson(res, 200, { ok: true, opened: target });
    } catch (error) {
        sendJson(res, 200, { ok: false, error: error.message });
    }
}

async function handleApi(req, res, route) {
    if (req.method === 'GET' && route === 'state') return sendJson(res, 200, statePayload());

    if (req.method === 'GET' && route.startsWith('jobs/')) {
        const job = jobs.get(route.slice(5));
        if (!job) throw Object.assign(new Error('Unknown job.'), { status: 404 });
        return sendJson(res, 200, { ok: true, job });
    }

    // Everything below writes to disk.
    if (req.headers['x-art-studio'] !== '1') {
        throw Object.assign(new Error('Missing X-Art-Studio header.'), { status: 403 });
    }

    switch (route) {
        case 'upload': return apiUpload(req, res);
        case 'projects': return apiProjects(req, res);
        case 'rename': return apiRename(req, res);
        case 'delete': return apiDelete(req, res);
        case 'thumbnails': return apiThumbnails(req, res);
        case 'adopt': return apiAdopt(req, res);
        case 'restore': return apiRestore(req, res);
        case 'reveal': return apiReveal(req, res);
        case 'sitemap': return sendJson(res, 200, { ok: true, ...touchArtLastmod() });
        default: throw Object.assign(new Error(`Unknown API route "${route}".`), { status: 404 });
    }
}

/* ==========================================================================
   Server
   ========================================================================== */

function createServer() {
    return http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);

        if (!isLoopbackHost(req.headers.host)) {
            sendJson(res, 403, { ok: false, error: 'This tool only answers requests addressed to localhost.' });
            return;
        }

        try {
            if (url.pathname.startsWith('/__studio/api/')) {
                await handleApi(req, res, url.pathname.slice('/__studio/api/'.length));
                return;
            }

            if (url.pathname === '/__studio' || url.pathname === '/__studio/') {
                if (!serveFile(req, res, path.join(STUDIO_DIR, 'studio.html'), 'no-store')) {
                    sendJson(res, 500, { ok: false, error: 'studio.html is missing.' });
                }
                return;
            }

            if (url.pathname.startsWith('/__studio/')) {
                const asset = path.join(STUDIO_DIR, path.basename(url.pathname));
                if (serveFile(req, res, asset, 'no-store')) return;
                sendJson(res, 404, { ok: false, error: 'Not found.' });
                return;
            }

            if (req.method !== 'GET' && req.method !== 'HEAD') {
                sendJson(res, 405, { ok: false, error: 'Only the studio API accepts writes.' });
                return;
            }

            const abs = resolveStaticPath(url.pathname);
            const ext = abs ? path.extname(abs).toLowerCase() : '';
            const cache = NO_STORE.has(ext) ? 'no-store' : 'no-cache';
            if (abs && serveFile(req, res, abs, cache)) return;

            sendJson(res, 404, { ok: false, error: 'Not found.' });
        } catch (error) {
            sendError(res, error);
        }
    });
}

function openBrowser(url) {
    const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
        spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref();
    } catch { /* the URL is printed either way */ }
}

function parseArgs(argv) {
    const args = { port: 8787, host: '127.0.0.1', open: true, thumbs: false, force: false };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--port' || arg === '-p') args.port = Number(argv[++i]);
        else if (arg.startsWith('--port=')) args.port = Number(arg.slice(7));
        else if (arg === '--host') args.host = argv[++i];
        else if (arg === '--no-open') args.open = false;
        else if (arg === '--thumbs') args.thumbs = true;
        else if (arg === '--force') args.force = true;
        else if (arg === '--help' || arg === '-h') args.help = true;
    }
    return args;
}

function help() {
    console.log(`
  Art studio — drag-and-drop gallery editor for sumyinz.com

    node tools/art-studio/server.js                 start the studio (opens a browser)
    node tools/art-studio/server.js --port 9000     use another port
    node tools/art-studio/server.js --no-open       do not open a browser
    node tools/art-studio/server.js --thumbs        rebuild missing/stale thumbnails, then exit
    node tools/art-studio/server.js --thumbs --force  rebuild every thumbnail, then exit

  Files it writes: images/, images/thumbs/, data/projects.json, sitemap.xml.
  Every write to data/projects.json is preceded by a backup in _studio/backups/.
`);
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) return help();

    if (args.thumbs) {
        const projects = readProjects();
        const health = computeHealth(projects);
        const images = (args.force ? health.entries.filter((e) => e.exists) : [...health.thumbsMissing, ...health.thumbsStale]).map((e) => e.image);
        if (!images.length) {
            console.log('Every thumbnail is already up to date.');
            return;
        }
        const thumbnailer = thumbs.describe();
        console.log(`Thumbnails: ${images.length} file(s) via ${thumbnailer.primary ? thumbnailer.primary.label : 'NO ENGINE'}`);
        if (!thumbnailer.script.available) console.log(`  scripts/generate-thumbs.sh cannot run here: ${thumbnailer.script.reason}`);
        const report = await thumbs.generateMany(images, {
            force: args.force,
            onProgress: (progress, file) => console.log(`  ${progress.done}/${progress.total}  ${file}`),
        });
        console.log(`\ngenerated ${report.generated} · skipped ${report.skipped} · failed ${report.failed}`);
        for (const failure of report.failures) console.log(`  ! ${failure.image}: ${failure.error}`);
        return;
    }

    const thumbnailer = thumbs.describe();
    const server = createServer();

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(args.port, args.host, resolve);
    });

    const url = `http://${args.host}:${args.port}/__studio/`;
    console.log(`\n  Art studio  →  ${url}`);
    console.log(`  Serving     →  ${ROOT}`);
    console.log(`  Thumbnails  →  ${thumbnailer.primary ? thumbnailer.primary.label : 'NONE — install ImageMagick, ffmpeg or cwebp'}`);
    console.log(`  Generator   →  ${thumbnailer.primary && thumbnailer.primary.id === 'script'
        ? `${thumbnailer.primary.detail} runs scripts/generate-thumbs.sh over images/`
        : `single-file conversion; scripts/generate-thumbs.sh cannot run here: ${thumbnailer.script.reason}`}`);
    console.log(`  Stop with   →  Ctrl+C\n`);

    if (args.open) openBrowser(url);
}

module.exports = { createServer, computeHealth, readProjects, writeProjects, titleFromFilename, nextId, slugify };

if (require.main === module) {
    main().catch((error) => {
        console.error(`\n  Could not start: ${error.message}\n`);
        process.exitCode = 1;
    });
}
